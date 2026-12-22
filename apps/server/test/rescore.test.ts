import { Application, Job, RecruiterProfile, mongoose } from "@tpo/db";
import type { UserRole } from "@tpo/shared";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useTestDb } from "../../../test/db.js";
import { createApp } from "../src/app.js";
import { screenApplicationQueue } from "../src/queue/queues.js";
import { signAccessToken } from "../src/utils/jwt.js";

useTestDb();
const app = createApp();
const enqueue = vi.mocked(screenApplicationQueue.add);
const oid = () => new mongoose.Types.ObjectId();
const tokenFor = (role: UserRole, id = oid()) => signAccessToken({ sub: id.toString(), role });
const rescore = (token: string, id: string) =>
  request(app).post(`/api/v1/applications/${id}/rescore`).set("Authorization", `Bearer ${token}`);

async function createRecruiter(companyId = oid()) {
  const userId = oid();
  await RecruiterProfile.create({ userId, companyId });
  return tokenFor("recruiter", userId);
}

async function createApplication(companyId: mongoose.Types.ObjectId, fields: object = {}) {
  const job = await Job.create({
    companyId, postedBy: oid(), title: "T", description: "d", jdText: "j", applicationDeadline: new Date(),
  });
  return Application.create({
    jobId: job._id, studentId: oid(), resumeId: oid(), aiScreeningResultId: oid(), screeningStatus: "done", ...fields,
  });
}

// The demo rules and the shared hourly cap are covered in demo.test.ts.
describe("POST /applications/:id/rescore", () => {
  const companyId = oid();
  let owner: string;

  beforeEach(async () => {
    enqueue.mockReset();
    owner = await createRecruiter(companyId);
  });

  it("queues one deduplicated job and keeps the current result", async () => {
    const application = await createApplication(companyId, { screeningStatus: "failed", screeningError: "busy" });
    const res = await rescore(owner, application.id).expect(202);

    expect(res.body.application).toMatchObject({
      screeningStatus: "pending",
      aiScreeningResultId: String(application.get("aiScreeningResultId")),
    });
    expect(res.body.application.screeningError).toBeUndefined();
    expect(enqueue).toHaveBeenCalledExactlyOnceWith(
      "screen-application",
      {
        applicationId: application.id,
        jobId: application.get("jobId").toString(),
        resumeId: application.get("resumeId").toString(),
        rescore: true,
      },
      { deduplication: { id: application.id } },
    );
  });

  it("allows an admin, but not another company's recruiter or a student", async () => {
    const { id } = await createApplication(companyId);
    await rescore(await createRecruiter(), id).expect(403);
    await rescore(tokenFor("student"), id).expect(403);
    expect(enqueue).not.toHaveBeenCalled();
    await rescore(tokenFor("tpo_admin"), id).expect(202);
  });

  it("returns 409 for an unscored applicant, and 404 for an unknown or malformed id", async () => {
    const { id } = await createApplication(companyId, { aiScreeningResultId: undefined, screeningStatus: undefined });
    await rescore(owner, id).expect(409);
    await rescore(owner, oid().toString()).expect(404);
    await rescore(owner, "nope").expect(404);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("marks the rescore failed, keeping the result, if it can't be queued", async () => {
    enqueue.mockRejectedValueOnce(new Error("redis down"));
    const { id } = await createApplication(companyId);
    await rescore(owner, id).expect(500);
    const saved = await Application.findById(id);
    expect(saved?.get("screeningStatus")).toBe("failed");
    expect(saved?.get("aiScreeningResultId")).toBeDefined();
  });
});
