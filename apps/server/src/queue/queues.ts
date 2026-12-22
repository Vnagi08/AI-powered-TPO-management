import { Queue } from "bullmq";
import { QUEUE_NAMES } from "@tpo/shared";
import { redisConnection } from "../config/redis.js";

// Retry transient failures (Gemini 429/503, network blips) with backoff instead of
// dropping the job on the first error. Six attempts wait 30s, 1m, 2m, 4m, then 8m
// (about 15 minutes in total) so short Gemini overloads can pass. Both processors are safe to re-run. Old jobs
// are trimmed so they don't fill the small Redis free tier.
const defaultJobOptions = {
  attempts: 6,
  backoff: { type: "exponential" as const, delay: 30000 },
  removeOnComplete: 500,
  removeOnFail: 1000,
};

// Producer side only — apps/server enqueues jobs, apps/ai-worker processes them.
export const parseResumeQueue = new Queue(QUEUE_NAMES.PARSE_RESUME, {
  connection: redisConnection,
  defaultJobOptions,
});

export const screenApplicationQueue = new Queue(QUEUE_NAMES.SCREEN_APPLICATION, {
  connection: redisConnection,
  defaultJobOptions,
});
