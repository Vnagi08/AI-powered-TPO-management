import { Resume, StudentProfile, mongoose } from "@tpo/db";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useTestDb } from "../../../test/db.js";
import { createApp } from "../src/app.js";
import { parseResumeQueue } from "../src/queue/queues.js";
import { signAccessToken } from "../src/utils/jwt.js";

useTestDb();
const app = createApp();
const enqueue = vi.mocked(parseResumeQueue.add);

async function createStudent(rollNumber: string) {
  const userId = new mongoose.Types.ObjectId();
  const profile = await StudentProfile.create({
    userId,
    fullName: rollNumber,
    rollNumber,
    department: "CSE",
    batchYear: 2027,
  });
  const id = userId.toString();
  return { id, profileId: profile._id, token: signAccessToken({ sub: id, role: "student" }) };
}

type Student = Awaited<ReturnType<typeof createStudent>>;

const createResume = (owner: Student, fields: object = { parseStatus: "failed", parseError: "busy" }) =>
  Resume.create({
    studentId: owner.profileId,
    fileUrl: "https://example.com/cv.pdf",
    fileType: "pdf",
    originalFilename: "cv.pdf",
    ...fields,
  });

const retry = (as: Student, pathUserId: string, resumeId: string) =>
  request(app)
    .post(`/api/v1/students/${pathUserId}/resumes/${resumeId}/retry`)
    .set("Authorization", `Bearer ${as.token}`);

describe("POST /students/:id/resumes/:resumeId/retry", () => {
  let owner: Student;
  let other: Student;

  beforeEach(async () => {
    enqueue.mockReset();
    [owner, other] = await Promise.all([createStudent("A1"), createStudent("B1")]);
  });

  it("re-queues the student's own failed resume", async () => {
    const id = (await createResume(owner)).id;
    const res = await retry(owner, owner.id, id).expect(202);

    expect(res.body.resume.parseStatus).toBe("pending");
    expect(res.body.resume.parseError).toBeUndefined();
    expect(enqueue).toHaveBeenCalledExactlyOnceWith(
      "parse-resume",
      { resumeId: id },
      { deduplication: { id } },
    );
  });

  it("returns 404 for another student's resume and leaves it unchanged", async () => {
    const id = (await createResume(owner)).id;
    await retry(other, other.id, id).expect(404);

    expect(enqueue).not.toHaveBeenCalled();
    expect((await Resume.findById(id))?.get("parseStatus")).toBe("failed");
  });

  it("returns 403 when using another student's path", async () => {
    const id = (await createResume(owner)).id;
    await retry(other, owner.id, id).expect(403);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("returns 409 when the resume is already parsed", async () => {
    const id = (await createResume(owner, { parseStatus: "parsed", parsedAt: new Date() })).id;
    await retry(owner, owner.id, id).expect(409);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("returns 404 for a malformed id", async () => {
    await retry(owner, owner.id, "nope").expect(404);
  });

  it("marks the resume failed again if it can't be queued", async () => {
    enqueue.mockRejectedValueOnce(new Error("redis down"));
    const id = (await createResume(owner)).id;
    await retry(owner, owner.id, id).expect(500);
    expect((await Resume.findById(id))?.get("parseStatus")).toBe("failed");
  });
});
