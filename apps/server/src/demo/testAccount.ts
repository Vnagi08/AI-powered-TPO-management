import { Application, Notification, Resume, StudentProfile, User } from "@tpo/db";
import { deleteCloudinaryFile, parseCloudinaryUrl, type CloudinaryFile } from "../config/storage.js";

export const TEST_ACCOUNT_EMAIL = "test-refresh@example.com";

/** What --remove-test-account would delete. Read-only. */
export async function planTestAccountRemoval() {
  const user = await User.findOne({ email: TEST_ACCOUNT_EMAIL });
  if (!user) return null;

  const profile = await StudentProfile.findOne({ userId: user._id });
  const resumes = profile ? await Resume.find({ studentId: profile._id }) : [];
  const files: CloudinaryFile[] = [];
  const keptFiles: string[] = [];

  const ownIds = resumes.map((r) => r._id);
  const otherUrls = resumes.length > 0 ? await Resume.find({ _id: { $nin: ownIds } }).distinct("fileUrl") : [];
  const usedByOthers = new Set(otherUrls.map((url) => parseCloudinaryUrl(url)?.publicId));
  for (const resume of resumes) {
    const url = resume.get("fileUrl") as string;
    const file = parseCloudinaryUrl(url);
    if (!file) {
      keptFiles.push(`${resume.get("originalFilename")}: not a file in the configured Cloudinary account`);
    } else if (usedByOthers.has(file.publicId)) {
      // Files used to be stored under their original name, so another student's resume
      // can point at the same file.
      keptFiles.push(`${file.publicId}: another student's resume uses the same file`);
    } else if (!files.some((f) => f.publicId === file.publicId)) {
      files.push(file);
    }
  }

  return {
    user,
    profile,
    resumes,
    files,
    keptFiles,
    // Reported only: deleting these was not part of the request.
    leftBehind: {
      applications: profile ? await Application.countDocuments({ studentId: profile._id }) : 0,
      notifications: await Notification.countDocuments({ userId: user._id }),
    },
  };
}

type RemovalPlan = NonNullable<Awaited<ReturnType<typeof planTestAccountRemoval>>>;

export async function removeTestAccount(plan: RemovalPlan): Promise<void> {
  // Files first: if Cloudinary fails, the records needed to try again still exist.
  for (const file of plan.files) {
    await deleteCloudinaryFile(file);
  }
  await Resume.deleteMany({ _id: { $in: plan.resumes.map((r) => r._id) } });
  if (plan.profile) await StudentProfile.deleteOne({ _id: plan.profile._id });
  await User.deleteOne({ _id: plan.user._id });
}
