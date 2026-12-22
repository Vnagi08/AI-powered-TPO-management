import request from "supertest";
import { expect, it, vi } from "vitest";

// Production limits, and set before app.ts reads the environment.
vi.hoisted(() => {
  process.env.NODE_ENV = "production";
});
const { createApp } = await import("../src/app.js");

const AUTH_LIMIT = 20;

it("gives each x-vercel-forwarded-for IP its own bucket", async () => {
  const app = createApp();
  // No cookie, so an allowed request is a 401 and never touches the database.
  const hit = (ip: string) =>
    request(app)
      .post("/api/v1/auth/refresh")
      .set("x-vercel-forwarded-for", ip)
      .set("x-forwarded-for", "10.0.0.1"); // the same proxy address for everyone

  for (let i = 0; i < AUTH_LIMIT; i++) {
    await hit("203.0.113.1").expect(401);
  }
  const blocked = await hit("203.0.113.1").expect(429);
  expect(blocked.body.error).toMatch(/too many requests/i);

  await hit("203.0.113.2").expect(401);
});
