import { AiScreeningResult, Application, Job, RecruiterProfile, StudentProfile, mongoose } from "@tpo/db";
import type { UserRole } from "@tpo/shared";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { useTestDb } from "../../../test/db.js";
import { createApp } from "../src/app.js";
import { signAccessToken } from "../src/utils/jwt.js";

useTestDb();
const app = createApp();
const oid = () => new mongoose.Types.ObjectId();

const get = (token: string, path: string) => request(app).get(`/api/v1${path}`).set("Authorization", `Bearer ${token}`);
const tokenFor = (role: UserRole, id = oid()) => signAccessToken({ sub: id.toString(), role });

async function createRecruiter() {
  const [userId, companyId] = [oid(), oid()];
  await RecruiterProfile.create({ userId, companyId });
  return { userId, companyId, token: tokenFor("recruiter", userId) };
}

/** All created in the same millisecond, so ordering depends on the tie-breaker. */
function createJobs(count: number, fields: object = {}) {
  const createdAt = new Date();
  return Job.insertMany(
    Array.from({ length: count }, (_, i) => ({
      companyId: oid(), postedBy: oid(), title: `Job ${i}`, description: "d", jdText: "j",
      applicationDeadline: new Date(Date.now() + 1e9), status: "open", createdAt, ...fields,
    })),
  );
}

const ids = (res: { body: { items: { id: string }[] } }) => res.body.items.map((i) => i.id);

describe("GET /jobs", () => {
  it("returns 20 per page by default, and every job exactly once", async () => {
    await createJobs(45);
    const token = tokenFor("student");
    const pages = await Promise.all(["", "?page=2", "?page=3"].map((q) => get(token, `/jobs${q}`).expect(200)));

    expect(pages.map((p) => p.body.items.length)).toEqual([20, 20, 5]);
    expect(pages[1]!.body).toMatchObject({ page: 2, limit: 20, total: 45 });
    expect(new Set(pages.flatMap(ids)).size).toBe(45);
  });

  it("returns an empty page past the end", async () => {
    await createJobs(3);
    const res = await get(tokenFor("student"), "/jobs?page=9&limit=2").expect(200);
    expect(res.body).toEqual({ items: [], page: 9, limit: 2, total: 3 });
  });

  it.each(["limit=51", "limit=0", "page=0", "page=-1", "page=1.5", "page=abc", "page=", "page=1&page=2", "page=1e300"])(
    "rejects ?%s",
    async (query) => {
      await get(tokenFor("student"), `/jobs?${query}`).expect(400);
    },
  );

  it("counts only what the user may see", async () => {
    const recruiter = await createRecruiter();
    await createJobs(2);
    await createJobs(4, { isDemo: true });
    await createJobs(3, { companyId: recruiter.companyId, status: "draft" });

    expect((await get(tokenFor("student"), "/jobs")).body.total).toBe(2);
    const mine = await get(recruiter.token, "/jobs?mine=true&limit=2").expect(200);
    expect(mine.body).toMatchObject({ total: 3, limit: 2 });
    expect(mine.body.items).toHaveLength(2);
  });
});

describe("GET /jobs/:id/applications", () => {
  async function createApplicants(companyId: mongoose.Types.ObjectId, scores: (number | null)[]) {
    const [job] = await createJobs(1, { companyId });
    for (const [i, matchScore] of scores.entries()) {
      const profile = await StudentProfile.create({
        userId: oid(), fullName: `S${i}`, rollNumber: `R${i}`, department: "CSE", batchYear: 2027,
      });
      const application = await Application.create({ jobId: job!._id, studentId: profile._id, resumeId: oid() });
      if (matchScore === null) continue;
      const result = await AiScreeningResult.create({
        applicationId: application._id, jobId: job!._id, resumeId: oid(), matchScore,
        reasoning: "r", recommendation: "possible_fit", modelUsed: "m", promptVersion: "v",
      });
      await Application.updateOne({ _id: application._id }, { aiScreeningResultId: result._id });
    }
    return job!.id as string;
  }

  it("ranks by score across pages, with unscored applicants last", async () => {
    const recruiter = await createRecruiter();
    const jobId = await createApplicants(recruiter.companyId, [null, 40, 0, 90, null, 70]);
    const pages = await Promise.all(
      [1, 2, 3].map((p) => get(recruiter.token, `/jobs/${jobId}/applications?limit=2&page=${p}`).expect(200)),
    );

    const items = pages.flatMap((p) => p.body.items);
    expect(items.map((a) => a.aiScreeningResultId?.matchScore)).toEqual([90, 70, 40, 0, undefined, undefined]);
    expect(new Set(items.map((a) => a.studentId.fullName)).size).toBe(6);
    expect(pages[0]!.body.total).toBe(6);
  });

  it("keeps the ownership, role and bounds checks", async () => {
    const [owner, other] = [await createRecruiter(), await createRecruiter()];
    const path = `/jobs/${await createApplicants(owner.companyId, [50])}/applications`;

    await get(other.token, path).expect(403);
    await get(tokenFor("student"), path).expect(403);
    await get(tokenFor("tpo_admin"), path).expect(200);
    await get(owner.token, `${path}?limit=51`).expect(400);
  });
});
