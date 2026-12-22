import { User } from "@tpo/db";
import { env } from "../config/env.js";
import { logger } from "../config/logger.js";
import { DEMO_LOGIN_EMAILS } from "../utils/demo.js";
import { seedDemo } from "./seed.js";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Weekly run: skipped if the demo was reset recently, by an earlier run or by hand. */
export const RESET_GUARD_MS = 6 * DAY_MS;
/** On startup: catches up only if the weekly run was missed. */
export const RESET_OVERDUE_MS = 7 * DAY_MS;

/**
 * Restores the demo data if the last reset is at least minAgeMs old. Does nothing unless
 * DEMO_MODE is on. seedDemo deletes only documents marked isDemo.
 */
export async function resetDemoIfDue(minAgeMs: number, now = new Date()): Promise<"off" | "recent" | "reset"> {
  if (!env.DEMO_MODE) return "off";

  // Every seed recreates the accounts, as its last step, so their creation date is the date
  // of the last complete reset. Without an account the demo is broken or was never seeded.
  const admin = await User.findOne({ isDemo: true, email: DEMO_LOGIN_EMAILS.tpo_admin });
  const lastReset = admin?.get("createdAt") as Date | undefined;
  if (lastReset && now.getTime() - lastReset.getTime() < minAgeMs) {
    logger.info({ lastReset }, "Demo reset skipped: the last one is recent");
    return "recent";
  }

  const { deleted, created } = await seedDemo(now);
  logger.info({ lastReset, deleted, created }, "Demo data reset");
  return "reset";
}
