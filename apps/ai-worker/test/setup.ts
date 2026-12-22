import { vi } from "vitest";

// Applies to every worker test file. Nothing here may reach Gemini or the internet.
vi.mock("../src/ai/clients/geminiClient.js", () => ({
  gemini: { models: { generateContent: vi.fn(), embedContent: vi.fn() } },
}));
vi.mock("../src/config/logger.js", async () => {
  const { pino } = await import("pino");
  return { logger: pino({ level: "silent" }) };
});

vi.stubGlobal("fetch", () => Promise.reject(new Error("Network calls are not allowed in tests")));
