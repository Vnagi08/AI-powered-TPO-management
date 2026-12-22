import { Application, Company, Job, Resume, StudentProfile, User, mongoose } from "@tpo/db";
import type { UserRole } from "@tpo/shared";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../../test/db.js";
import { createApp } from "../src/app.js";
import { env } from "../src/config/env.js";
import { seedDemo } from "../src/demo/seed.js";
import { screenApplicationQueue } from "../src/queue/queues.js";
import { signAccessToken } from "../src/utils/jwt.js";

useTestDb();
const app = createApp();
const API = "/api/v1";

const demoLogin = (role: string) => request(app).post(`${API}/auth/demo-login`).send({ role });

interface Session {
  id: string;
  token: string;
  cookie: string;
}

async function loginAs(role: UserRole): Promise<Session> {
  const res = await demoLogin(role).expect(200);
  return { id: res.body.user.id, token: res.body.accessToken, cookie: res.get("Set-Cookie")![0]!.split(";")[0]! };
}

function as(session: { token: string }) {
  const send = (method: "get" | "post" | "patch") => (path: string, body?: object) =>
    request(app)[method](`${API}${path}`).set("Authorization", `Bearer ${session.token}`).send(body);
  return { get: send("get"), post: send("post"), patch: send("patch") };
}

/** One real document of each kind, as a college using the same database would have. */
async function createRealData() {
  const oid = () => new mongoose.Types.ObjectId();
  const [student, recruiter, admin] = await User.insertMany([
    { email: "real.student@college.edu", passwordHash: "x", fullName: "Real Student", role: "student" },
    { email: "real.recruiter@corp.com", passwordHash: "x", fullName: "Real Recruiter", role: "recruiter" },
    { email: "real.admin@college.edu", passwordHash: "x", fullName: "Real Admin", role: "tpo_admin" },
  ]);
  const company = await Company.create({ name: "Real Corp" });
  const profile = await StudentProfile.create({
    userId: student!._id, fullName: "Real Student", rollNumber: "R1", department: "Real Dept", batchYear: 2027,
  });
  const resume = await Resume.create({
    studentId: profile._id, fileUrl: "https://example.com/r.pdf", fileType: "pdf", originalFilename: "real.pdf",
    parsedAt: new Date(), parsedData: { skills: ["Node.js"] }, embedding: Array(256).fill(1),
  });
  const job = await Job.create({
    companyId: company._id, postedBy: recruiter!._id, title: "Real Job", description: "d", jdText: "j",
    applicationDeadline: new Date(Date.now() + 1e9), status: "open",
  });
  const application = await Application.create({ jobId: job._id, studentId: oid(), resumeId: resume._id });
  const session = (user: typeof student, role: UserRole) => ({ token: signAccessToken({ sub: user!.id, role }) });
  return {
    studentId: student!.id as string, companyId: company.id as string, jobId: job.id as string,
    resumeId: resume.id as string, applicationId: application.id as string,
    student: session(student, "student"), admin: session(admin, "tpo_admin"),
  };
}

beforeEach(async () => {
  env.DEMO_MODE = true;
  await seedDemo();
});
afterEach(() => {
  env.DEMO_MODE = false;
});

describe("demo login", () => {
  it("is a 404 when DEMO_MODE is off, and /health says so", async () => {
    env.DEMO_MODE = false;
    await demoLogin("student").expect(404);
    expect((await request(app).get(`${API}/health`)).body.demoMode).toBe(false);
  });

  it.each(["student", "recruiter", "tpo_admin"] as const)("logs in as %s", async (role) => {
    const session = await loginAs(role);
    const me = await as(session).get("/users/me").expect(200);
    expect(me.body.user).toMatchObject({ role, isDemo: true });
  });

  it("rejects an unknown role", async () => {
    await demoLogin("superuser").expect(400);
  });

  it("is a 503 when the demo data has not been seeded", async () => {
    await User.deleteMany({});
    await demoLogin("student").expect(503);
  });

  it("keeps every visitor signed in when several share an account", async () => {
    const first = await loginAs("student");
    const second = await loginAs("student");
    const refresh = (s: Session) => request(app).post(`${API}/auth/refresh`).set("Cookie", s.cookie);

    await refresh(first).expect(200);
    await refresh(second).expect(200);
    await request(app).post(`${API}/auth/logout`).set("Cookie", second.cookie).expect(204);
    await refresh(first).expect(200);
  });

  it("ends existing demo sessions when DEMO_MODE is turned off", async () => {
    const session = await loginAs("student");
    env.DEMO_MODE = false;
    await as(session).get("/users/me").expect(401);
    await request(app).post(`${API}/auth/refresh`).set("Cookie", session.cookie).expect(401);
  });

  it("does not issue password resets for demo accounts or let anyone register the demo domain", async () => {
    await request(app).post(`${API}/auth/forgot-password`).send({ email: "student@demo.example.com" }).expect(200);
    const user = await User.findOne({ email: "student@demo.example.com" }).select("+passwordResetToken");
    expect(user?.get("passwordResetToken")).toBeUndefined();

    await request(app)
      .post(`${API}/auth/register`)
      .send({ email: "me@Demo.example.com", password: "password1", fullName: "Me", role: "student" })
      .expect(400);
  });
});

describe("demo restrictions", () => {
  it("blocks changes to the shared accounts, resume uploads and new companies", async () => {
    const [student, recruiter, admin] = [await loginAs("student"), await loginAs("recruiter"), await loginAs("tpo_admin")];
    const company = await Company.findOne({ isDemo: true });

    for (const session of [student, recruiter, admin]) {
      await as(session).patch("/users/me", { fullName: "Hacked" }).expect(403);
    }
    await as(student).patch(`/students/${student.id}/profile`, {}).expect(403);
    await as(recruiter).patch(`/recruiters/${recruiter.id}/profile`, { companyId: company!.id }).expect(403);
    await as(admin).patch(`/students/${student.id}/profile`, {}).expect(403);
    await as(admin).post("/companies", { name: "New Co" }).expect(403);

    const upload = await as(student).post(`/students/${student.id}/resumes`).expect(403);
    expect(upload.body.error).toMatch(/turned off in the demo/);
  });

  it("blocks changing real data", async () => {
    const real = await createRealData();
    const [student, recruiter, admin] = [await loginAs("student"), await loginAs("recruiter"), await loginAs("tpo_admin")];
    const demoResume = await Resume.findOne({ isDemo: true });

    await as(student).post(`/jobs/${real.jobId}/applications`, { resumeId: demoResume!.id }).expect(403);
    for (const session of [recruiter, admin]) {
      await as(session).patch(`/jobs/${real.jobId}`, { title: "Hacked" }).expect(403);
      await as(session).post(`/jobs/${real.jobId}/publish`).expect(403);
      await as(session).post(`/jobs/${real.jobId}/screen`).expect(403);
      await as(session).patch(`/applications/${real.applicationId}/status`, { status: "rejected" }).expect(403);
      await as(session).post(`/applications/${real.applicationId}/rescore`).expect(403);
    }
    await as(admin).patch(`/companies/${real.companyId}/verify`, { verifiedByAdmin: true }).expect(403);

    expect((await Job.findById(real.jobId))?.get("title")).toBe("Real Job");
    expect((await Application.findById(real.applicationId))?.get("status")).toBe("applied");
    expect((await Company.findById(real.companyId))?.get("verifiedByAdmin")).toBe(false);
  });

  it("never shows real data to demo users", async () => {
    const real = await createRealData();
    const [student, recruiter, admin] = [await loginAs("student"), await loginAs("recruiter"), await loginAs("tpo_admin")];

    await as(admin).get(`/students/${real.studentId}/profile`).expect(403);
    await as(admin).get(`/students/${real.studentId}/resumes`).expect(403);
    await as(admin).get(`/jobs/${real.jobId}/applications`).expect(403);
    await as(admin).get(`/applications/${real.applicationId}/ai-result`).expect(403);
    await as(student).get(`/jobs/${real.jobId}`).expect(403);
    await as(student).get(`/companies/${real.companyId}`).expect(403);

    const [jobs, companies, placements, search] = await Promise.all([
      as(student).get("/jobs"),
      as(admin).get("/companies"),
      as(admin).get("/analytics/placements"),
      as(recruiter).post("/search/resumes", { query: "Node.js", limit: 50 }),
    ]);
    expect(jobs.body.items.length).toBeGreaterThan(0);
    expect(search.body.results).toHaveLength(10);
    expect(placements.body.totalStudents).toBe(10);
    for (const res of [jobs, companies, placements, search]) {
      expect(JSON.stringify(res.body)).not.toMatch(/Real |real\.pdf/);
    }
  });

  it("never shows demo data to real users", async () => {
    const real = await createRealData();
    const demoJob = await Job.findOne({ isDemo: true, status: "open" });
    const demoStudent = await User.findOne({ isDemo: true, role: "student" });

    expect((await as(real.student).get("/jobs")).body.items).toHaveLength(1);
    expect((await as(real.admin).get("/companies")).body.companies).toHaveLength(1);
    expect((await as(real.admin).get("/analytics/placements")).body.totalStudents).toBe(1);
    const search = await as(real.admin).post("/search/resumes", { query: "Node.js", limit: 50 });
    expect(search.body.results).toHaveLength(1);

    await as(real.student).post(`/jobs/${demoJob!.id}/applications`, { resumeId: real.resumeId }).expect(404);
    await as(real.admin).get(`/students/${demoStudent!.id}/profile`).expect(404);
    await as(real.admin).patch(`/jobs/${demoJob!.id}`, { title: "x" }).expect(404);
    const demoApplication = await Application.findOne({ isDemo: true, aiScreeningResultId: { $exists: true } });
    await as(real.admin).post(`/applications/${demoApplication!.id}/rescore`).expect(404);
  });

  it("caps AI screening and rescoring together for the shared account", async () => {
    const recruiter = await loginAs("recruiter");
    const job = await Job.findOne({ isDemo: true, title: "Backend Engineer" });
    const screen = () => as(recruiter).post(`/jobs/${job!.id}/screen`);

    expect((await screen().expect(202)).body.enqueued).toBe(2);
    expect(screenApplicationQueue.addBulk).toHaveBeenCalled();
    const scored = await Application.findOne({ jobId: job!._id, aiScreeningResultId: { $exists: true } });
    const rescore = () => as(recruiter).post(`/applications/${scored!.id}/rescore`);
    for (let i = 0; i < 2; i++) await screen().expect(202);
    for (let i = 0; i < 2; i++) await rescore().expect(202);
    await screen().expect(429);
    await rescore().expect(429);
  });
});

describe("using the demo", () => {
  it("marks everything a visitor creates, so a reseed removes it", async () => {
    const [student, recruiter] = [await loginAs("student"), await loginAs("recruiter")];
    const job = await Job.findOne({ isDemo: true, title: "Frontend Engineer" });
    const resume = (await as(student).get(`/students/${student.id}/resumes`)).body.resumes[0];

    const applied = await as(student).post(`/jobs/${job!.id}/applications`, { resumeId: resume.id }).expect(201);
    await as(recruiter)
      .patch(`/applications/${applied.body.application.id}/status`, { status: "screening" })
      .expect(200);
    await as(recruiter)
      .post("/jobs", { title: "Visitor job", description: "d", jdText: "j", applicationDeadline: "2030-01-01" })
      .expect(201);

    for (const [name, collection] of Object.entries(mongoose.connection.collections)) {
      expect(await collection.countDocuments({ isDemo: { $ne: true } }), name).toBe(0);
    }
    await seedDemo();
    expect(await Job.countDocuments({ title: "Visitor job" })).toBe(0);
    expect(await Application.countDocuments({ _id: applied.body.application.id })).toBe(0);
  });

  it("shows recruiters applicant names and scores", async () => {
    const recruiter = await loginAs("recruiter");
    const job = await Job.findOne({ isDemo: true, title: "Backend Engineer" });
    const res = await as(recruiter).get(`/jobs/${job!.id}/applications`).expect(200);
    expect(res.body.items[0]).toMatchObject({
      studentId: { fullName: "Aarav Sharma" },
      aiScreeningResultId: { matchScore: 92 },
    });
  });
});
