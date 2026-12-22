import type { Job } from "bullmq";
import { env } from "../config/env.js";

/** Uses AI_FALLBACK_MODEL, when set, for a job's last attempt. */
export function selectModel(job: Job): string {
  // attemptsMade counts finished attempts, so the one running now is attemptsMade + 1.
  const isLastAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
  return isLastAttempt && env.AI_FALLBACK_MODEL ? env.AI_FALLBACK_MODEL : env.AI_SCREENING_MODEL;
}
