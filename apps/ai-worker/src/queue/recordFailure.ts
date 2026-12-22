import type { Job } from "bullmq";
import { QUEUE_NAMES, type ParseResumeJobData, type ScreenApplicationJobData } from "@tpo/shared";
import { Application, Resume } from "@tpo/db";

/**
 * True once BullMQ will not retry the job again. finishedOn covers failures that end a
 * job before its attempts run out, such as repeated stalls when the host restarts.
 */
export function isFinalFailure(job: Job): boolean {
  return job.attemptsMade >= (job.opts.attempts ?? 1) || Boolean(job.finishedOn);
}

/**
 * The message is shown to users, so raw errors stay in the logs: they can contain
 * provider responses or a signed resume URL.
 */
function userFacingError(err: Error): string {
  const status = (err as { status?: unknown }).status;
  if (status === 429 || status === 503) {
    return "The AI service was too busy. Please try again later.";
  }
  return "Something went wrong while processing this resume. Please try again.";
}

/** Marks the record behind a permanently failed job, unless an earlier run already succeeded. */
export async function recordFinalFailure(job: Job, err: Error): Promise<void> {
  const message = userFacingError(err);

  if (job.queueName === QUEUE_NAMES.PARSE_RESUME) {
    const { resumeId } = job.data as ParseResumeJobData;
    await Resume.updateOne(
      { _id: resumeId, parsedAt: null },
      { $set: { parseStatus: "failed", parseError: message } },
    );
  } else if (job.queueName === QUEUE_NAMES.SCREEN_APPLICATION) {
    const { applicationId } = job.data as ScreenApplicationJobData;
    await Application.updateOne(
      { _id: applicationId, screeningStatus: { $ne: "done" } },
      { $set: { screeningStatus: "failed", screeningError: message } },
    );
  }
}
