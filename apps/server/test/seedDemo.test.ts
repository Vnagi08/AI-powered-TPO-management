import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { Application, Company, Notification, Resume, StudentProfile, User, mongoose } from "@tpo/db";
import { describe, expect, inject, it, vi } from "vitest";
import { useTestDb } from "../../../test/db.js";
import { deleteCloudinaryFile, parseCloudinaryUrl } from "../src/config/storage.js";
import { buildDemoDocuments, countDocuments, countExistingDemo, seedDemo } from "../src/demo/seed.js";
import { TEST_ACCOUNT_EMAIL, planTestAccountRemoval, removeTestAccount } from "../src/demo/testAccount.js";

vi.mock("../src/config/storage.js", () => ({
  // Stands in for a configured account: "https://files/<publicId>".
  parseCloudinaryUrl: vi.fn((url: string) =>
    url.startsWith("https://files/") ? { publicId: url.slice(14), type: "authenticated" } : null,
  ),
  deleteCloudinaryFile: vi.fn(async () => undefined),
}));

useTestDb();


/** Every document in the database, for exact before/after comparisons. */
async function snapshot(filter: object) {
  const entries = Object.entries(mongoose.connection.collections);
  return Object.fromEntries(
    await Promise.all(entries.map(async ([name, c]) => [name, await c.find(filter).sort({ _id: 1 }).toArray()] as const)),
  );
}

async function createStudent(email: string, rollNumber: string, files: string[]) {
  const user = await User.create({ email, passwordHash: "x", fullName: "S", role: "student" });
  const profile = await StudentProfile.create({
    userId: user._id, fullName: "S", rollNumber, department: "CSE", batchYear: 2027,
  });
  const resumes = await Resume.insertMany(
    files.map((f) => ({ studentId: profile._id, fileUrl: `https://files/${f}`, fileType: "pdf" as const, originalFilename: f })),
  );
  return { user, profile, resumes };
}

describe("seedDemo", () => {
  it("creates exactly the planned documents, all marked as demo", async () => {
    const { created } = await seedDemo();
    expect(created).toEqual(countDocuments(buildDemoDocuments()));
    expect(await countExistingDemo()).toEqual(created);
    expect(await User.countDocuments({ email: { $not: /@demo\.example\.com$/ } })).toBe(0);
    const resume = await Resume.findOne().select("+embedding");
    expect(resume?.get("embedding").length).toBeGreaterThan(0);
  });

  it("leaves real data untouched, however often it runs", async () => {
    const { user, profile, resumes } = await createStudent("real@college.edu", "R1", ["real.pdf"]);
    await Company.create({ name: "Real Corp", isDemo: false });
    await Application.create({ jobId: user._id, studentId: profile._id, resumeId: resumes[0]!._id });
    await Notification.create({ userId: user._id, type: "t", title: "t", body: "b" });
    const real = { isDemo: { $ne: true } };
    const before = await snapshot(real);

    const first = await seedDemo();
    const second = await seedDemo();

    expect(second.deleted).toEqual(first.created);
    expect(await countExistingDemo()).toEqual(first.created);
    expect(await snapshot(real)).toEqual(before);
  });

  it("stops before changing anything if real data uses a demo value", async () => {
    await seedDemo();
    await Company.updateOne({ name: "Nimbus Cloudworks" }, { $unset: { isDemo: "" } });
    const before = await snapshot({});
    await expect(seedDemo()).rejects.toThrow(/Nimbus Cloudworks/);
    expect(await snapshot({})).toEqual(before);
  });
});

describe("test account removal", () => {
  it("does nothing when the account doesn't exist", async () => {
    await createStudent("real@college.edu", "R1", ["a.pdf"]);
    expect(await planTestAccountRemoval()).toBeNull();
  });

  it("deletes only that account, and keeps a file another student also uses", async () => {
    const real = await createStudent("real@college.edu", "R1", ["shared.pdf"]);
    await createStudent(TEST_ACCOUNT_EMAIL, "T1", ["own.pdf", "shared.pdf"]);

    const plan = await planTestAccountRemoval();
    expect(plan?.files).toEqual([{ publicId: "own.pdf", type: "authenticated" }]);
    expect(plan?.keptFiles).toEqual([expect.stringContaining("shared.pdf")]);
    expect(deleteCloudinaryFile).not.toHaveBeenCalled();

    await removeTestAccount(plan!);
    expect(deleteCloudinaryFile).toHaveBeenCalledExactlyOnceWith({ publicId: "own.pdf", type: "authenticated" });
    expect((await User.find()).map((u) => u.id)).toEqual([real.user.id]);
    expect((await StudentProfile.find()).map((p) => p.id)).toEqual([real.profile.id]);
    expect((await Resume.find()).map((r) => r.id)).toEqual([real.resumes[0]!.id]);
  });
});

describe("parseCloudinaryUrl", () => {
  it("reads the public id from signed and unsigned URLs of our account only", async () => {
    vi.resetModules();
    vi.stubEnv("CLOUDINARY_CLOUD_NAME", "ours");
    vi.stubEnv("CLOUDINARY_API_KEY", "k");
    vi.stubEnv("CLOUDINARY_API_SECRET", "s");
    const real = await vi.importActual<{ parseCloudinaryUrl: typeof parseCloudinaryUrl }>("../src/config/storage.js");
    vi.unstubAllEnvs();
    const parse = real.parseCloudinaryUrl;

    expect(parse("https://res.cloudinary.com/ours/raw/authenticated/s--aB1_x-9z--/v17/resumes/my%20cv.pdf")).toEqual({
      publicId: "resumes/my cv.pdf",
      type: "authenticated",
    });
    expect(parse("https://res.cloudinary.com/ours/raw/upload/v17/resumes/cv.pdf")?.type).toBe("upload");
    expect(parse("https://res.cloudinary.com/theirs/raw/upload/v17/resumes/cv.pdf")).toBeNull();
    expect(parse("/demo-resume.html")).toBeNull();
  });
});

describe("npm run seed:demo -- --dry-run", () => {
  it("writes nothing, not even collections or indexes", async () => {
    const uri = new URL(inject("mongoUri"));
    uri.pathname = "/dry-run-check";
    const cwd = fileURLToPath(new URL("..", import.meta.url));
    const { stdout } = await promisify(execFile)(
      process.execPath,
      ["--conditions=development", "--import", "tsx", "src/scripts/seedDemo.ts", "--dry-run", "--remove-test-account"],
      { cwd, env: { ...process.env, MONGODB_URI: uri.toString() } },
    );

    expect(stdout).toContain("DRY RUN");
    expect(stdout).toContain("not found, nothing to delete");
    const client = await mongoose.mongo.MongoClient.connect(uri.toString());
    expect(await client.db().listCollections().toArray()).toEqual([]);
    await client.close();
  }, 60_000);
});
