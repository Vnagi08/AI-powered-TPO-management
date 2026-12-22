import cron from "node-cron";
import { env } from "../config/env.js";
import { logger } from "../config/logger.js";
import { RESET_GUARD_MS, RESET_OVERDUE_MS, resetDemoIfDue } from "../demo/reset.js";
import { runRecruiterDigest } from "./recruiterDigest.js";

/**
 * Cron lives in the API server, not apps/ai-worker, despite ARCHITECTURE.md §9
 * originally sketching it as a worker concern — the digest needs email
 * (RESEND_API_KEY), which only the server holds under our AI-key isolation
 * split (worker = GEMINI_API_KEY for generation only). See ARCHITECTURE.md §14.
 */
export function startCronJobs(): void {
  // Daily at 08:00 server time. Call runRecruiterDigest() directly to test
  // without waiting for the schedule.
  cron.schedule("0 8 * * *", () => {
    runRecruiterDigest().catch((err) => logger.error({ err }, "Recruiter digest cron failed"));
  });
  logger.info("Cron jobs scheduled (recruiter digest: daily 08:00)");

  if (env.DEMO_MODE) {
    const reset = (minAgeMs: number) => {
      resetDemoIfDue(minAgeMs).catch((err) => logger.error({ err }, "Demo reset failed"));
    };
    cron.schedule("0 3 * * 0", () => reset(RESET_GUARD_MS), { timezone: "Asia/Kolkata" });
    // A free Render instance is normally asleep at that hour and the run is lost, so an
    // overdue reset also happens the next time the server starts.
    reset(RESET_OVERDUE_MS);
    logger.info("Demo reset scheduled (Sundays 03:00 IST)");
  }
}
