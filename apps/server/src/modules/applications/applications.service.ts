import { AiScreeningResult, Application, ApplicationEvent, Job, Resume, StudentProfile, User, mongoose } from "@tpo/db";
import type { ApplicationStatus, PaginationInput } from "@tpo/shared";
import { sendEmail } from "../../config/email.js";
import { AppError } from "../../middleware/errorHandler.js";
import { assertDemoScope } from "../../utils/demo.js";
import { createNotification } from "../notifications/notifications.service.js";
import { screenApplicationQueue } from "../../queue/queues.js";

async function notifyUser(userId: string, type: string, title: string, body: string, isDemo: boolean) {
  await createNotification(userId, type, title, body, isDemo);
  const user = await User.findById(userId);
  if (user) {
    await sendEmail({ to: user.get("email"), subject: title, html: `<p>${body}</p>` });
  }
}

// Hard safety cap on one screening trigger — see ARCHITECTURE.md §14 recommendation #2.
// Mirrors apps/ai-worker's AI_MAX_RESUMES_PER_BATCH; kept as a local constant here since
// this is the side that decides batch size (by enqueuing), not the side that spends tokens.
const MAX_RESUMES_PER_SCREENING_BATCH = 200;
const MAX_DEMO_RESUMES_PER_SCREENING_BATCH = 5;

// Recruiter/admin-driven forward flow (see ARCHITECTURE.md §9). "withdrawn" is
// deliberately absent here — only the applicant can withdraw their own application.
const FORWARD_TRANSITIONS: Record<ApplicationStatus, ApplicationStatus[]> = {
  applied: ["screening", "rejected"],
  screening: ["shortlisted", "rejected"],
  shortlisted: ["interview", "rejected"],
  interview: ["offered", "rejected"],
  offered: [],
  rejected: [],
  withdrawn: [],
};

const WITHDRAWABLE_FROM: ApplicationStatus[] = ["applied", "screening", "shortlisted", "interview"];

async function recordEvent(
  applicationId: string,
  fromStatus: string | null,
  toStatus: string,
  actorUserId: string,
  isDemo: boolean,
  note?: string,
) {
  await ApplicationEvent.create({
    applicationId,
    fromStatus,
    toStatus,
    actorUserId,
    note,
    ...(isDemo && { isDemo }),
  });
}

export async function applyToJob(jobId: string, studentUserId: string, resumeId: string, isDemo: boolean) {
  const job = await Job.findById(jobId);
  if (job) assertDemoScope(job, isDemo, "Job not found");
  if (!job || job.get("status") !== "open") {
    throw new AppError(400, "This job is not currently accepting applications");
  }
  if (job.get("applicationDeadline") < new Date()) {
    throw new AppError(400, "The application deadline for this job has passed");
  }

  const profile = await StudentProfile.findOne({ userId: studentUserId });
  if (!profile) {
    throw new AppError(400, "Complete your student profile before applying");
  }

  // Job.eligibleDepartments/eligibleBatchYears/minCgpa (see packages/shared job.schema.ts)
  // are recruiter-set filters — an empty array means "no restriction on this axis".
  const eligibleDepartments = job.get("eligibleDepartments") as string[];
  const eligibleBatchYears = job.get("eligibleBatchYears") as number[];
  const minCgpa = job.get("minCgpa") as number | null | undefined;

  if (eligibleDepartments.length > 0 && !eligibleDepartments.includes(profile.get("department"))) {
    throw new AppError(403, `This job is only open to: ${eligibleDepartments.join(", ")}`);
  }
  if (eligibleBatchYears.length > 0 && !eligibleBatchYears.includes(profile.get("batchYear"))) {
    throw new AppError(403, `This job is only open to batch year(s): ${eligibleBatchYears.join(", ")}`);
  }
  if (minCgpa != null) {
    const cgpa = profile.get("cgpa") as number | null | undefined;
    if (cgpa == null || cgpa < minCgpa) {
      throw new AppError(403, `This job requires a minimum CGPA of ${minCgpa}`);
    }
  }

  const resume = await Resume.findOne({ _id: resumeId, studentId: profile._id });
  if (!resume) {
    throw new AppError(400, "That resume was not found on your profile");
  }

  const existing = await Application.findOne({ jobId, studentId: profile._id });
  if (existing) {
    throw new AppError(409, "You have already applied to this job");
  }

  const application = await Application.create({
    jobId,
    studentId: profile._id,
    resumeId,
    status: "applied",
    ...(isDemo && { isDemo }),
  });
  await recordEvent(application._id.toString(), null, "applied", studentUserId, isDemo);

  await notifyUser(
    job.get("postedBy").toString(),
    "new_application",
    "New application received",
    `${profile.get("fullName")} applied to "${job.get("title")}".`,
    isDemo,
  );

  return application;
}

export async function listMyApplications(studentUserId: string) {
  const profile = await StudentProfile.findOne({ userId: studentUserId });
  if (!profile) return [];
  return Application.find({ studentId: profile._id })
    .populate("jobId", "title")
    .sort({ createdAt: -1 });
}

async function assertOwnsJob(jobId: string, companyId: string | null, isDemo: boolean) {
  const job = await Job.findById(jobId);
  if (!job) {
    throw new AppError(404, "Job not found");
  }
  assertDemoScope(job, isDemo, "Job not found");
  if (companyId !== null && job.get("companyId").toString() !== companyId) {
    throw new AppError(403, "You can only manage your own company's jobs");
  }
  return job;
}

/**
 * Scored applicants first (highest match on top), unscored ones after — the "ranked
 * applicant view" from ARCHITECTURE.md §7.3. The score lives in another collection, so the
 * database joins it before sorting: ranking must cover every applicant, not just one page.
 */
export async function listApplicantsForJob(
  jobId: string,
  companyId: string | null,
  isDemo: boolean,
  { page, limit }: PaginationInput,
) {
  const job = await assertOwnsJob(jobId, companyId, isDemo);
  const [ranked, total] = await Promise.all([
    Application.aggregate<{ _id: mongoose.Types.ObjectId }>([
      { $match: { jobId: job._id } },
      {
        $lookup: {
          from: AiScreeningResult.collection.name,
          localField: "aiScreeningResultId",
          foreignField: "_id",
          pipeline: [{ $project: { matchScore: 1 } }],
          as: "result",
        },
      },
      { $project: { createdAt: 1, score: { $first: "$result.matchScore" } } },
      // A missing score sorts below every number. _id breaks ties, so pages never overlap.
      { $sort: { score: -1, createdAt: -1, _id: -1 } },
      { $skip: (page - 1) * limit },
      { $limit: limit },
    ]),
    Application.countDocuments({ jobId: job._id }),
  ]);

  const applications = await Application.find({ _id: { $in: ranked.map((r) => r._id) } })
    .populate("aiScreeningResultId")
    .populate("studentId", "fullName department batchYear");
  const byId = new Map(applications.map((a) => [a.id as string, a]));
  const items = ranked.flatMap((r) => byId.get(r._id.toString()) ?? []);
  return { items, page, limit, total };
}

export async function triggerScreeningForJob(jobId: string, companyId: string | null, isDemo: boolean) {
  const job = await assertOwnsJob(jobId, companyId, isDemo);

  const applications = await Application.find({
    jobId,
    aiScreeningResultId: { $exists: false },
  }).limit(isDemo ? MAX_DEMO_RESUMES_PER_SCREENING_BATCH : MAX_RESUMES_PER_SCREENING_BATCH);

  const unscreened = {
    _id: { $in: applications.map((a) => a._id) },
    aiScreeningResultId: { $exists: false },
  };
  await Application.updateMany(unscreened, {
    $set: { screeningStatus: "pending" },
    $unset: { screeningError: "" },
  });

  try {
    // Deduplicated per application, so screening again while a job is still waiting to
    // retry doesn't score the same applicant twice.
    await screenApplicationQueue.addBulk(
      applications.map((application) => ({
        name: "screen-application",
        data: {
          applicationId: application._id.toString(),
          jobId: job._id.toString(),
          resumeId: application.get("resumeId").toString(),
        },
        opts: { deduplication: { id: application._id.toString() } },
      })),
    );
  } catch (err) {
    await Application.updateMany(unscreened, {
      $set: { screeningStatus: "failed", screeningError: "Could not start screening. Please try again." },
    });
    throw err;
  }

  return { enqueued: applications.length };
}

/** Scores one applicant again. The worker keeps the current result until the new one is saved. */
export async function rescoreApplication(applicationId: string, companyId: string | null, isDemo: boolean) {
  const application = mongoose.isValidObjectId(applicationId) ? await Application.findById(applicationId) : null;
  if (!application) {
    throw new AppError(404, "Application not found");
  }
  await assertOwnsJob(application.get("jobId").toString(), companyId, isDemo);
  if (!application.get("aiScreeningResultId")) {
    throw new AppError(409, "This applicant has not been scored yet");
  }

  application.set({ screeningStatus: "pending", screeningError: undefined });
  await application.save();
  try {
    // The same deduplication id as normal screening: clicking twice queues one job.
    await screenApplicationQueue.add(
      "screen-application",
      {
        applicationId,
        jobId: application.get("jobId").toString(),
        resumeId: application.get("resumeId").toString(),
        rescore: true,
      },
      { deduplication: { id: applicationId } },
    );
  } catch (err) {
    application.set({ screeningStatus: "failed", screeningError: "Could not start rescoring. Please try again." });
    await application.save();
    throw err;
  }
  return application;
}

export async function getAiResult(applicationId: string, actor: UpdateStatusActor) {
  const application = await Application.findById(applicationId);
  if (!application) {
    throw new AppError(404, "Application not found");
  }

  if (actor.role === "student") {
    const profile = await StudentProfile.findById(application.get("studentId"));
    if (!profile || profile.get("userId").toString() !== actor.userId) {
      throw new AppError(403, "You can only view your own application results");
    }
  } else {
    await assertOwnsJob(application.get("jobId").toString(), actor.companyId, actor.isDemo);
  }

  const resultId = application.get("aiScreeningResultId");
  if (!resultId) {
    throw new AppError(404, "This application has not been screened yet");
  }
  const result = await AiScreeningResult.findById(resultId);
  if (!result) {
    throw new AppError(404, "AI screening result not found");
  }
  return result;
}

interface UpdateStatusActor {
  userId: string;
  role: "student" | "recruiter" | "tpo_admin";
  companyId: string | null; // recruiter's own company; null for tpo_admin (no restriction)
  isDemo: boolean;
}

export async function updateApplicationStatus(
  applicationId: string,
  actor: UpdateStatusActor,
  targetStatus: ApplicationStatus,
  note: string | undefined,
) {
  const application = await Application.findById(applicationId);
  if (!application) {
    throw new AppError(404, "Application not found");
  }
  const currentStatus = application.get("status") as ApplicationStatus;
  const jobId = application.get("jobId").toString();

  let studentProfile;
  if (actor.role === "student") {
    studentProfile = await StudentProfile.findById(application.get("studentId"));
    if (!studentProfile || studentProfile.get("userId").toString() !== actor.userId) {
      throw new AppError(403, "You can only withdraw your own applications");
    }
    if (targetStatus !== "withdrawn") {
      throw new AppError(403, "Students may only withdraw an application");
    }
    if (!WITHDRAWABLE_FROM.includes(currentStatus)) {
      throw new AppError(400, `Cannot withdraw an application in status "${currentStatus}"`);
    }
  } else {
    await assertOwnsJob(jobId, actor.companyId, actor.isDemo);
    const allowed = FORWARD_TRANSITIONS[currentStatus] ?? [];
    if (!allowed.includes(targetStatus)) {
      throw new AppError(
        400,
        `Cannot move an application from "${currentStatus}" to "${targetStatus}"`,
      );
    }
  }

  application.set("status", targetStatus);
  await application.save();
  await recordEvent(applicationId, currentStatus, targetStatus, actor.userId, actor.isDemo, note);

  // Drives the placement-rate analytics in Phase 8 — an offer is the signal
  // StudentProfile.placementStatus otherwise never had a writer for.
  if (targetStatus === "offered") {
    await StudentProfile.findByIdAndUpdate(application.get("studentId"), {
      placementStatus: "placed",
    });
  }

  const job = await Job.findById(jobId);
  if (job) {
    if (actor.role === "student") {
      await notifyUser(
        job.get("postedBy").toString(),
        "application_withdrawn",
        "Candidate withdrew their application",
        `An applicant withdrew from "${job.get("title")}".`,
        actor.isDemo,
      );
    } else {
      studentProfile ??= await StudentProfile.findById(application.get("studentId"));
      if (studentProfile) {
        await notifyUser(
          studentProfile.get("userId").toString(),
          "status_change",
          "Your application status changed",
          `Your application to "${job.get("title")}" is now "${targetStatus}".`,
          actor.isDemo,
        );
      }
    }
  }

  return application;
}
