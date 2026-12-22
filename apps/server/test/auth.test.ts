import { User } from "@tpo/db";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { useTestDb } from "../../../test/db.js";
import { createApp } from "../src/app.js";

useTestDb();
const app = createApp();

const account = { email: "asha@example.com", password: "correct-horse", fullName: "Asha", role: "student" };

const register = (body: object = account) => request(app).post("/api/v1/auth/register").send(body);
const login = (password = account.password) =>
  request(app).post("/api/v1/auth/login").send({ email: account.email, password });
const refresh = (cookie: string) => request(app).post("/api/v1/auth/refresh").set("Cookie", cookie);

/** The "refreshToken=..." pair from Set-Cookie, ready to send back. */
function refreshCookie(res: request.Response): string {
  const cookies = res.get("Set-Cookie") ?? [];
  const cookie = cookies.find((c) => c.startsWith("refreshToken="));
  if (!cookie) throw new Error("Response set no refresh cookie");
  return cookie.split(";")[0]!;
}

async function registerAndLogin(): Promise<string> {
  await register().expect(201);
  return refreshCookie(await login().expect(200));
}

describe("register", () => {
  it("creates the user without exposing the password hash", async () => {
    const res = await register().expect(201);

    expect(res.body.user).toMatchObject({ email: account.email, role: "student" });
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|\$2b\$/);
    const stored = await User.findOne({ email: account.email }).select("+passwordHash");
    expect(stored?.get("passwordHash")).not.toBe(account.password);
  });

  it("rejects a duplicate email", async () => {
    await register().expect(201);
    await register().expect(409);
  });

  it("does not allow self-registering as an admin", async () => {
    await register({ ...account, role: "tpo_admin" }).expect(400);
    expect(await User.countDocuments()).toBe(0);
  });
});

describe("login", () => {
  it("returns an access token and an httpOnly refresh cookie", async () => {
    await register();
    const res = await login().expect(200);

    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(res.get("Set-Cookie")?.[0]).toMatch(/^refreshToken=.*HttpOnly/);
    await request(app)
      .get("/api/v1/users/me")
      .set("Authorization", `Bearer ${res.body.accessToken}`)
      .expect(200);
  });

  it("gives the same error for a wrong password and an unknown email", async () => {
    const unknown = await login().expect(401);
    await register();
    const wrong = await login("wrong-password").expect(401);
    expect(wrong.body).toEqual(unknown.body);
  });

  it("rejects an unverified account", async () => {
    await register();
    await User.updateOne({ email: account.email }, { isEmailVerified: false });
    await login().expect(403);
  });
});

describe("refresh", () => {
  it("rotates the token, and the new one works", async () => {
    const first = await registerAndLogin();
    const res = await refresh(first).expect(200);
    const second = refreshCookie(res);

    expect(second).not.toBe(first);
    expect(res.body.accessToken).toEqual(expect.any(String));
    await refresh(second).expect(200);
  });

  it("rejects a used token and revokes the whole session", async () => {
    const first = await registerAndLogin();
    const second = refreshCookie(await refresh(first).expect(200));

    await refresh(first).expect(401);
    // Reuse suggests theft, so the token that was still valid must stop working too.
    await refresh(second).expect(401);
  });

  it("rejects a missing or forged token", async () => {
    await request(app).post("/api/v1/auth/refresh").expect(401);
    await refresh("refreshToken=not-a-jwt").expect(401);
  });
});

describe("logout", () => {
  it("clears the cookie and revokes the refresh token", async () => {
    const cookie = await registerAndLogin();
    const res = await request(app).post("/api/v1/auth/logout").set("Cookie", cookie).expect(204);

    expect(res.get("Set-Cookie")?.[0]).toMatch(/^refreshToken=;.*Expires=Thu, 01 Jan 1970/);
    await refresh(cookie).expect(401);
  });

  it("succeeds without a session", async () => {
    await request(app).post("/api/v1/auth/logout").expect(204);
  });
});
