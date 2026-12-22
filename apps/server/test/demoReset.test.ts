import { Company, Job, User } from "@tpo/db";
import cron from "node-cron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useTestDb } from "../../../test/db.js";
import { env } from "../src/config/env.js";
import { logger } from "../src/config/logger.js";
import { startCronJobs } from "../src/cron/index.js";
import { RESET_GUARD_MS, RESET_OVERDUE_MS, resetDemoIfDue } from "../src/demo/reset.js";
import { countExistingDemo, seedDemo } from "../src/demo/seed.js";

vi.mock("node-cron", () => ({ default: { schedule: vi.fn() } }));
useTestDb();

const DAY_MS = 24 * 60 * 60 * 1000;
const inDays = (days: number) => new Date(Date.now() + days * DAY_MS);
const addVisitorJob = async () => {
  const job = await Job.findOne({ isDemo: true });
  await Job.create({ ...job!.toObject(), _id: undefined, title: "Visitor job" });
};
const visitorJobs = () => Job.countDocuments({ title: "Visitor job" });

beforeEach(() => {
  vi.mocked(cron.schedule).mockClear();
  env.DEMO_MODE = true;
});
afterEach(() => {
  env.DEMO_MODE = false;
});

describe("resetDemoIfDue", () => {
  it("does nothing unless DEMO_MODE is on", async () => {
    await seedDemo();
    await addVisitorJob();
    env.DEMO_MODE = false;
    expect(await resetDemoIfDue(RESET_GUARD_MS, inDays(30))).toBe("off");
    expect(await visitorJobs()).toBe(1);
  });

  it("skips a reset within 6 days of the last one, and runs after that", async () => {
    await seedDemo();
    await addVisitorJob();
    expect(await resetDemoIfDue(RESET_GUARD_MS, inDays(5.9))).toBe("recent");
    expect(await visitorJobs()).toBe(1);

    expect(await resetDemoIfDue(RESET_GUARD_MS, inDays(6.1))).toBe("reset");
    expect(await visitorJobs()).toBe(0);
    expect(await resetDemoIfDue(RESET_GUARD_MS)).toBe("recent"); // e.g. after a restart
  });

  it("touches only demo data, and logs a summary", async () => {
    // Includes the account that only `seed:demo --remove-test-account` may delete.
    await User.create({ email: "test-refresh@example.com", passwordHash: "x", fullName: "T", role: "student" });
    await Company.create({ name: "Real Corp" });
    const real = { isDemo: { $ne: true } };
    const before = [await User.find(real).lean(), await Company.find(real).lean()];
    const { created } = await seedDemo();
    const info = vi.spyOn(logger, "info");

    expect(await resetDemoIfDue(RESET_GUARD_MS, inDays(7))).toBe("reset");

    expect([await User.find(real).lean(), await Company.find(real).lean()]).toEqual(before);
    expect(await countExistingDemo()).toEqual(created);
    expect(info).toHaveBeenCalledWith(expect.objectContaining({ deleted: created, created }), "Demo data reset");
  });

  it("repairs a demo whose last reset was cut off", async () => {
    const { created } = await seedDemo();
    await User.deleteMany({ isDemo: true }); // accounts are created last
    expect(await resetDemoIfDue(RESET_OVERDUE_MS)).toBe("reset");
    expect(await countExistingDemo()).toEqual(created);
  });
});

describe("startCronJobs", () => {
  const demoSchedule = () => vi.mocked(cron.schedule).mock.calls.find(([expression]) => expression === "0 3 * * 0");

  it("schedules the reset for Sunday 03:00 IST in demo mode", async () => {
    await seedDemo();
    startCronJobs();
    expect(demoSchedule()?.[2]).toEqual({ timezone: "Asia/Kolkata" });
  });

  it("does not schedule or run it otherwise", async () => {
    env.DEMO_MODE = false;
    startCronJobs();
    expect(demoSchedule()).toBeUndefined();
    expect(await User.countDocuments({})).toBe(0);
  });
});
