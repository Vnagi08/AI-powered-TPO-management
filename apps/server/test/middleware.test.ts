import express, { type RequestHandler } from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { requireAuth, requireRole } from "../src/middleware/auth.js";
import { AppError, errorHandler } from "../src/middleware/errorHandler.js";
import { sanitizeMongo } from "../src/middleware/sanitizeMongo.js";
import { asyncHandler } from "../src/utils/asyncHandler.js";
import { signAccessToken } from "../src/utils/jwt.js";

const bearer = (role: "student" | "recruiter" | "tpo_admin") =>
  `Bearer ${signAccessToken({ sub: "507f1f77bcf86cd799439011", role })}`;

describe("requireAuth and requireRole", () => {
  const app = express();
  app.get("/admin", requireAuth, requireRole("tpo_admin"), (req, res) => {
    res.json(req.user);
  });
  app.use(errorHandler);
  const get = (authorization?: string) => {
    const req = request(app).get("/admin");
    return authorization ? req.set("Authorization", authorization) : req;
  };

  it("returns 401 without a valid token", async () => {
    await get().expect(401);
    await get("Basic abc").expect(401);
    await get("Bearer not-a-jwt").expect(401);
  });

  it("returns 401 for an expired token or one signed with another secret", async () => {
    const claims = { sub: "1", role: "tpo_admin" };
    await get(`Bearer ${jwt.sign(claims, process.env.JWT_ACCESS_SECRET!, { expiresIn: -1 })}`).expect(401);
    await get(`Bearer ${jwt.sign(claims, "some-other-secret")}`).expect(401);
  });

  it("returns 403 for a valid token with the wrong role", async () => {
    await get(bearer("student")).expect(403);
    await get(bearer("recruiter")).expect(403);
  });

  it("lets the right role through", async () => {
    const res = await get(bearer("tpo_admin")).expect(200);
    expect(res.body.role).toBe("tpo_admin");
  });

  it("is applied to real routes", async () => {
    const real = createApp();
    await request(real).get("/api/v1/analytics/placements").expect(401);
    await request(real).get("/api/v1/analytics/placements").set("Authorization", bearer("student")).expect(403);
  });
});

describe("sanitizeMongo", () => {
  const app = express();
  app.use(express.json(), sanitizeMongo);
  const echo: RequestHandler = (req, res) => {
    res.json({ body: req.body, query: req.query });
  };
  app.all("/echo", echo);

  it("strips operator and dotted keys from the body at any depth", async () => {
    const res = await request(app)
      .post("/echo")
      .send({ email: { $gt: "" }, list: [{ $ne: 1, ok: 1 }], "a.b": 1, keep: "a.b $c" });
    expect(res.body.body).toEqual({ email: {}, list: [{ ok: 1 }], keep: "a.b $c" });
  });

  it("strips them from the query, which is read-only in Express 5", async () => {
    const res = await request(app).get("/echo?$where=1&a.b=2&status=open").expect(200);
    expect(res.body.query).toEqual({ status: "open" });
  });

  it("neutralises a login body that uses an operator as the email", async () => {
    const res = await request(createApp())
      .post("/api/v1/auth/login")
      .send({ email: { $gt: "" }, password: { $gt: "" } })
      .expect(400);
    expect(res.body.accessToken).toBeUndefined();
  });
});

describe("errors", () => {
  it("asyncHandler sends rejections to the error handler", async () => {
    const app = express();
    app.get(
      "/",
      asyncHandler(async () => {
        throw new AppError(418, "teapot");
      }),
    );
    app.use(errorHandler);
    const res = await request(app).get("/").expect(418);
    expect(res.body).toEqual({ error: "teapot" });
  });

  it("returns a JSON 404 for an unknown route", async () => {
    const res = await request(createApp()).get("/api/v1/nope").expect(404);
    expect(res.body.error).toContain("/api/v1/nope");
  });
});
