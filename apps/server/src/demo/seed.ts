import { createHash, randomBytes } from "node:crypto";
import {
  AiScreeningResult,
  Application,
  ApplicationEvent,
  Company,
  Job,
  Notification,
  RecruiterProfile,
  Resume,
  StudentProfile,
  User,
  mongoose,
} from "@tpo/db";
import type { AiRecommendation, ApplicationStatus, ResumeData, UserRole } from "@tpo/shared";
import { embedDocument, usesFixtureEmbeddings } from "../ai/geminiClient.js";
import { env } from "../config/env.js";
import { hashPassword } from "../utils/password.js";
import { admin, applications, companies, jobs, notifications, recruiters, students } from "./data.js";

export type Counts = Record<string, number>;

const DAY_MS = 24 * 60 * 60 * 1000;
const BATCH_YEAR = 2027;

/** The same key always gives the same id, so demo sessions survive a reseed. */
function demoId(kind: string, key: string) {
  const hex = createHash("sha256").update(`demo:${kind}:${key}`).digest("hex").slice(0, 24);
  return new mongoose.Types.ObjectId(hex);
}

const userId = (role: UserRole, key: string) => demoId(role, key);

/** Statuses an application passed through to reach its current one. */
function statusPath(status: ApplicationStatus): ApplicationStatus[] {
  const forward: ApplicationStatus[] = ["applied", "screening", "shortlisted", "interview", "offered"];
  if (status === "rejected") return ["applied", "screening", "rejected"];
  if (status === "withdrawn") return ["applied", "screening", "withdrawn"];
  return forward.slice(0, forward.indexOf(status) + 1);
}

// The same bands as the worker's scoring rubric.
function recommendationFor(score: number): AiRecommendation {
  if (score >= 80) return "strong_fit";
  return score >= 40 ? "possible_fit" : "not_a_fit";
}

function resumeText(name: string, resume: ResumeData): string {
  return [
    name,
    `Skills: ${resume.skills.join(", ")}`,
    ...resume.education.map((e) => `${e.degree}, ${e.institution}, ${e.year}`),
    ...resume.experience.map((e) => `${e.role} at ${e.company} (${e.durationMonths} months): ${e.summary}`),
  ].join("\n");
}

const byKey = <T extends { key: string }>(items: readonly T[], key: string): T => {
  const item = items.find((i) => i.key === key);
  if (!item) throw new Error(`Demo data refers to an unknown key: ${key}`);
  return item;
};

/** Builds every demo document in memory. Embeddings and the password hash are added when seeding. */
export function buildDemoDocuments(now = new Date()) {
  const daysAgo = (days: number) => new Date(now.getTime() - days * DAY_MS);
  const base = { isDemo: true as const };
  const user = (role: UserRole, person: { key: string; name: string; email: string }) => ({
    ...base,
    _id: userId(role, person.key),
    email: person.email,
    fullName: person.name,
    role,
    isEmailVerified: true,
    status: "active" as const,
  });
  const offered = new Set(applications.filter((a) => a.status === "offered").map((a) => a.student));

  const applicationDocs = applications.map((a) => {
    const key = `${a.student}:${a.job}`;
    return {
      ...base,
      _id: demoId("application", key),
      jobId: demoId("job", a.job),
      studentId: demoId("profile", a.student),
      resumeId: demoId("resume", a.student),
      status: a.status,
      ...(a.screening && { aiScreeningResultId: demoId("result", key), screeningStatus: "done" as const }),
      createdAt: daysAgo(a.daysAgo),
    };
  });

  return {
    users: [
      user("tpo_admin", admin),
      ...recruiters.map((r) => user("recruiter", r)),
      ...students.map((s) => user("student", s)),
    ],
    companies: companies.map((c) => ({
      ...base,
      _id: demoId("company", c.key),
      name: c.name,
      industry: c.industry,
      website: `https://${c.key}.example.com`,
      verifiedByAdmin: c.verified,
    })),
    recruiterProfiles: recruiters.map((r) => ({
      ...base,
      userId: userId("recruiter", r.key),
      companyId: demoId("company", r.company),
      designation: r.designation,
      isCompanyAdmin: true,
    })),
    studentProfiles: students.map((s, i) => ({
      ...base,
      _id: demoId("profile", s.key),
      userId: userId("student", s.key),
      fullName: s.name,
      rollNumber: `DEMO-${String(i + 1).padStart(3, "0")}`,
      department: s.department,
      batchYear: BATCH_YEAR,
      cgpa: s.cgpa,
      skills: s.resume.skills,
      resumeIds: [demoId("resume", s.key)],
      activeResumeId: demoId("resume", s.key),
      placementStatus: offered.has(s.key) ? ("placed" as const) : ("unplaced" as const),
    })),
    resumes: students.map((s) => ({
      ...base,
      _id: demoId("resume", s.key),
      studentId: demoId("profile", s.key),
      // There is no real file: this is a static page in apps/client/public.
      fileUrl: "/demo-resume.html",
      fileType: "pdf" as const,
      originalFilename: `${s.name.replace(/[^A-Za-z]+/g, "_")}_Resume.pdf`,
      parsedText: resumeText(s.name, s.resume),
      parsedData: s.resume,
      parsedAt: daysAgo(60),
      parseStatus: "parsed" as const,
    })),
    jobs: jobs.map((j) => ({
      ...base,
      _id: demoId("job", j.key),
      companyId: demoId("company", j.company),
      postedBy: userId("recruiter", j.recruiter),
      title: j.title,
      description: j.description,
      jdText: `${j.title}. ${j.description} ${j.requirements} Required skills: ${j.requiredSkills.join(", ")}.`,
      requiredSkills: j.requiredSkills,
      eligibleDepartments: j.eligibleDepartments,
      eligibleBatchYears: [BATCH_YEAR],
      minCgpa: j.minCgpa,
      location: j.location,
      employmentType: j.employmentType,
      applicationDeadline: j.status === "closed" ? daysAgo(j.postedDaysAgo - 14) : daysAgo(-90),
      status: j.status,
      createdAt: daysAgo(j.postedDaysAgo),
    })),
    applications: applicationDocs,
    applicationEvents: applications.flatMap((a) => {
      const path = statusPath(a.status);
      return path.map((toStatus, i) => ({
        ...base,
        applicationId: demoId("application", `${a.student}:${a.job}`),
        fromStatus: path[i - 1],
        toStatus,
        actorUserId:
          toStatus === "applied" || toStatus === "withdrawn"
            ? userId("student", a.student)
            : userId("recruiter", byKey(jobs, a.job).recruiter),
        createdAt: daysAgo(a.daysAgo - (i * a.daysAgo) / (path.length + 1)),
      }));
    }),
    aiScreeningResults: applications.flatMap((a) => {
      if (!a.screening) return [];
      const key = `${a.student}:${a.job}`;
      const required = byKey(jobs, a.job).requiredSkills;
      const has = new Set(byKey(students, a.student).resume.skills);
      return {
        ...base,
        _id: demoId("result", key),
        applicationId: demoId("application", key),
        jobId: demoId("job", a.job),
        resumeId: demoId("resume", a.student),
        matchScore: a.screening.score,
        matchedSkills: required.filter((s) => has.has(s)),
        missingSkills: required.filter((s) => !has.has(s)),
        reasoning: a.screening.reasoning,
        recommendation: recommendationFor(a.screening.score),
        // Written by hand, so not credited to a real model or prompt.
        modelUsed: "demo-precomputed",
        promptVersion: "demo",
        createdAt: daysAgo(a.daysAgo - 1),
      };
    }),
    notifications: notifications.map((n) => ({
      ...base,
      userId: userId(n.user.role, n.user.key),
      type: n.type,
      title: n.title,
      body: n.body,
      isRead: n.isRead ?? false,
      createdAt: daysAgo(n.daysAgo),
    })),
  };
}

type DemoDocuments = ReturnType<typeof buildDemoDocuments>;

export function countDocuments(docs: DemoDocuments): Counts {
  return Object.fromEntries(Object.entries(docs).map(([name, list]) => [name, list.length]));
}

// The only filter used for deleting. Every demo document carries the flag, including
// those created while someone uses the demo.
const DEMO_ONLY = { isDemo: true } as const;

/** What a reseed would delete. Read-only. */
export async function countExistingDemo(): Promise<Counts> {
  return {
    users: await User.countDocuments(DEMO_ONLY),
    companies: await Company.countDocuments(DEMO_ONLY),
    recruiterProfiles: await RecruiterProfile.countDocuments(DEMO_ONLY),
    studentProfiles: await StudentProfile.countDocuments(DEMO_ONLY),
    resumes: await Resume.countDocuments(DEMO_ONLY),
    jobs: await Job.countDocuments(DEMO_ONLY),
    applications: await Application.countDocuments(DEMO_ONLY),
    applicationEvents: await ApplicationEvent.countDocuments(DEMO_ONLY),
    aiScreeningResults: await AiScreeningResult.countDocuments(DEMO_ONLY),
    notifications: await Notification.countDocuments(DEMO_ONLY),
  };
}

async function deleteDemo(): Promise<Counts> {
  return {
    users: (await User.deleteMany(DEMO_ONLY)).deletedCount,
    companies: (await Company.deleteMany(DEMO_ONLY)).deletedCount,
    recruiterProfiles: (await RecruiterProfile.deleteMany(DEMO_ONLY)).deletedCount,
    studentProfiles: (await StudentProfile.deleteMany(DEMO_ONLY)).deletedCount,
    resumes: (await Resume.deleteMany(DEMO_ONLY)).deletedCount,
    jobs: (await Job.deleteMany(DEMO_ONLY)).deletedCount,
    applications: (await Application.deleteMany(DEMO_ONLY)).deletedCount,
    applicationEvents: (await ApplicationEvent.deleteMany(DEMO_ONLY)).deletedCount,
    aiScreeningResults: (await AiScreeningResult.deleteMany(DEMO_ONLY)).deletedCount,
    notifications: (await Notification.deleteMany(DEMO_ONLY)).deletedCount,
  };
}

/** Real documents that already use a unique value the demo needs. Seeding stops if there are any. */
export async function findConflicts(docs: DemoDocuments): Promise<string[]> {
  const real = { isDemo: { $ne: true } };
  const [users, realCompanies, profiles] = await Promise.all([
    User.find({ ...real, email: { $in: docs.users.map((u) => u.email) } }),
    Company.find({ ...real, name: { $in: docs.companies.map((c) => c.name) } }),
    StudentProfile.find({ ...real, rollNumber: { $in: docs.studentProfiles.map((s) => s.rollNumber) } }),
  ]);
  return [
    ...users.map((u) => `user ${u.get("email")}`),
    ...realCompanies.map((c) => `company "${c.get("name")}"`),
    ...profiles.map((p) => `roll number ${p.get("rollNumber")}`),
  ];
}

/** Replaces all demo data. Everything that can fail beforehand is done before the first delete. */
export async function seedDemo(now = new Date()): Promise<{ deleted: Counts; created: Counts }> {
  const docs = buildDemoDocuments(now);

  const conflicts = await findConflicts(docs);
  if (conflicts.length > 0) {
    throw new Error(`Non-demo data already uses these values, so nothing was changed: ${conflicts.join(", ")}`);
  }

  // No one is ever told this password: demo users sign in through /auth/demo-login.
  const passwordHash = await hashPassword(randomBytes(32).toString("base64url"));
  const embeddingModel = usesFixtureEmbeddings ? "dry-run-fixture" : env.GEMINI_EMBEDDING_MODEL;
  const resumes = await Promise.all(
    docs.resumes.map(async (r) => ({ ...r, embedding: await embedDocument(r.parsedText), embeddingModel })),
  );

  const deleted = await deleteDemo();

  await Company.insertMany(docs.companies);
  await RecruiterProfile.insertMany(docs.recruiterProfiles);
  await StudentProfile.insertMany(docs.studentProfiles);
  await Resume.insertMany(resumes);
  await Job.insertMany(docs.jobs);
  await Application.insertMany(docs.applications);
  await ApplicationEvent.insertMany(docs.applicationEvents);
  await AiScreeningResult.insertMany(docs.aiScreeningResults);
  await Notification.insertMany(docs.notifications);
  // Last: their creation date marks a complete reset (see reset.ts), and nobody can log in
  // to a half-filled demo.
  await User.insertMany(docs.users.map((u) => ({ ...u, passwordHash })));

  return { deleted, created: countDocuments(docs) };
}
