import { vi } from "vitest";

// Applies to every server test file. Nothing here may reach Redis or the internet.
vi.mock("../src/config/redis.js", () => ({ redisConnection: { ping: vi.fn(async () => "PONG") } }));
vi.mock("../src/queue/queues.js", () => ({
  parseResumeQueue: { add: vi.fn(async () => undefined) },
  screenApplicationQueue: { add: vi.fn(async () => undefined), addBulk: vi.fn(async () => undefined) },
}));
vi.mock("../src/config/logger.js", async () => {
  const { pino } = await import("pino");
  return { logger: pino({ level: "silent" }) };
});

vi.stubGlobal("fetch", () => Promise.reject(new Error("Network calls are not allowed in tests")));
