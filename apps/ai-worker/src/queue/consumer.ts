import { Worker } from "bullmq";
import { QUEUE_NAMES } from "@tpo/shared";
import { redisConnection } from "../config/redis.js";
import { logger } from "../config/logger.js";
import { selectModel } from "../ai/selectModel.js";
import { isFinalFailure, recordFinalFailure } from "./recordFailure.js";
import { processParseResume } from "./processors/parseResume.processor.js";
import { processScreenApplication } from "./processors/screenApplication.processor.js";

// BullMQ's defaults poll Redis about 50 times a minute even when idle, which would use up
// Upstash's free monthly quota if the service stays awake all day. New jobs still start at
// once: they wake the blocked call. Only a job cut off by a crash waits longer to restart.
const workerOptions = { connection: redisConnection, drainDelay: 60, stalledInterval: 120_000 };

export function startConsumers(): Worker[] {
  const parseResumeWorker = new Worker(
    QUEUE_NAMES.PARSE_RESUME,
    async (job) => processParseResume(job.data, selectModel(job)),
    workerOptions,
  );

  const screenApplicationWorker = new Worker(
    QUEUE_NAMES.SCREEN_APPLICATION,
    async (job) => processScreenApplication(job.data, selectModel(job)),
    workerOptions,
  );

  for (const worker of [parseResumeWorker, screenApplicationWorker]) {
    worker.on("completed", (job) => logger.info({ jobId: job.id, queue: job.queueName }, "Job completed"));
    worker.on("failed", (job, err) => {
      logger.error(
        { jobId: job?.id, queue: job?.queueName, attempt: job?.attemptsMade, maxAttempts: job?.opts.attempts, err },
        "Job failed",
      );
      if (job && isFinalFailure(job)) {
        recordFinalFailure(job, err).catch((recordErr) =>
          logger.error({ jobId: job.id, queue: job.queueName, err: recordErr }, "Could not record job failure"),
        );
      }
    });
  }

  return [parseResumeWorker, screenApplicationWorker];
}
