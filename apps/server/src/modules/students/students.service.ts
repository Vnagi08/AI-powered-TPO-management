import { mongoose, StudentProfile, Resume, User } from "@tpo/db";
import type { StudentProfileInput } from "@tpo/shared";
import { AppError } from "../../middleware/errorHandler.js";
import { uploadResumeFile } from "../../config/storage.js";
import { parseResumeQueue } from "../../queue/queues.js";

export async function getStudentProfile(userId: string) {
  const profile = await StudentProfile.findOne({ userId });
  if (!profile) {
    throw new AppError(404, "Student profile not yet created — PATCH this endpoint to create it");
  }
  return profile;
}

/** Creates the profile on first call, updates it on every subsequent call. */
export async function upsertStudentProfile(userId: string, input: StudentProfileInput) {
  // fullName lives on User (see ARCHITECTURE.md §14) — only needed here for the
  // insert branch, since $setOnInsert is ignored on an update to an existing doc.
  const user = await User.findById(userId);
  if (!user) {
    throw new AppError(404, "User not found");
  }

  return StudentProfile.findOneAndUpdate(
    { userId },
    { $set: input, $setOnInsert: { userId, fullName: user.get("fullName") } },
    { new: true, upsert: true },
  );
}

function inferFileType(filename: string): "pdf" | "docx" {
  return filename.toLowerCase().endsWith(".docx") ? "docx" : "pdf";
}

/**
 * Hands off to apps/ai-worker (see ARCHITECTURE.md §7.2) — text extraction + Gemini
 * structured extraction happen there, off the request/response cycle. Deduplicated per
 * resume, so repeated retries can't queue a second job while one is active or waiting.
 */
async function enqueueParse(resumeId: string): Promise<void> {
  try {
    await parseResumeQueue.add("parse-resume", { resumeId }, { deduplication: { id: resumeId } });
  } catch (err) {
    await Resume.updateOne(
      { _id: resumeId, parsedAt: null },
      { $set: { parseStatus: "failed", parseError: "Could not start parsing. Please try again." } },
    );
    throw err;
  }
}

export async function addResume(userId: string, file: Express.Multer.File) {
  const profile = await StudentProfile.findOne({ userId });
  if (!profile) {
    throw new AppError(400, "Complete your student profile before adding a resume");
  }

  const fileUrl = await uploadResumeFile(file.buffer, file.originalname);

  const resume = await Resume.create({
    studentId: profile._id,
    fileUrl,
    fileType: inferFileType(file.originalname),
    originalFilename: file.originalname,
    parseStatus: "pending",
  });

  profile.get("resumeIds").push(resume._id);
  if (!profile.get("activeResumeId")) {
    profile.set("activeResumeId", resume._id);
  }
  await profile.save();

  await enqueueParse(resume._id.toString());

  return resume;
}

/** Only finds resumes on this student's own profile, so another student's id is a 404. */
export async function retryResumeParse(userId: string, resumeId: string) {
  const profile = await StudentProfile.findOne({ userId });
  const resume =
    profile && mongoose.isValidObjectId(resumeId)
      ? await Resume.findOne({ _id: resumeId, studentId: profile._id })
      : null;
  if (!resume) {
    throw new AppError(404, "Resume not found");
  }
  if (resume.get("parsedAt")) {
    throw new AppError(409, "This resume has already been parsed");
  }

  resume.set("parseStatus", "pending");
  resume.set("parseError", undefined);
  await resume.save();
  await enqueueParse(resumeId);

  return resume;
}

export async function listResumes(userId: string) {
  const profile = await StudentProfile.findOne({ userId });
  if (!profile) {
    throw new AppError(404, "Student profile not found");
  }
  return Resume.find({ studentId: profile._id }).sort({ createdAt: -1 });
}
