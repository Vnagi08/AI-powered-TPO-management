import { connectDB, disconnectDB, mongoose } from "@tpo/db";
import { usesFixtureEmbeddings } from "../ai/geminiClient.js";
import { env } from "../config/env.js";
import { buildDemoDocuments, countDocuments, countExistingDemo, findConflicts, seedDemo, type Counts } from "../demo/seed.js";
import { TEST_ACCOUNT_EMAIL, planTestAccountRemoval, removeTestAccount } from "../demo/testAccount.js";
import { DEMO_LOGIN_EMAILS } from "../utils/demo.js";

/**
 * Creates the public demo's data, replacing any earlier demo data. Only documents marked
 * isDemo are ever deleted.
 *
 * Usage:
 *   npm run seed:demo --workspace=apps/server -- [--dry-run] [--remove-test-account]
 *
 * --dry-run               Print the plan without changing anything.
 * --remove-test-account   Also delete test-refresh@example.com, its student profile, its
 *                         resumes and their Cloudinary files.
 */

const KNOWN_FLAGS = ["--dry-run", "--remove-test-account"];

function printCounts(title: string, counts: Counts): void {
  console.log(`\n${title}`);
  for (const [name, count] of Object.entries(counts)) {
    console.log(`  ${name.padEnd(20)}${count}`);
  }
}

async function handleTestAccount(dryRun: boolean): Promise<void> {
  const plan = await planTestAccountRemoval();
  if (!plan) {
    console.log(`\nTest account ${TEST_ACCOUNT_EMAIL}: not found, nothing to delete`);
    return;
  }

  if (!dryRun) await removeTestAccount(plan);
  console.log(`\nTest account ${TEST_ACCOUNT_EMAIL}: ${dryRun ? "would delete" : "deleted"}`);
  console.log(`  user                ${plan.user._id}`);
  console.log(`  student profile     ${plan.profile?._id ?? "none"}`);
  console.log(`  resumes             ${plan.resumes.map((r) => r.get("originalFilename")).join(", ") || "none"}`);
  console.log(`  Cloudinary files    ${plan.files.map((f) => f.publicId).join(", ") || "none"}`);
  for (const reason of plan.keptFiles) console.log(`  file NOT deleted    ${reason}`);
  for (const [name, count] of Object.entries(plan.leftBehind)) {
    if (count > 0) console.log(`  WARNING: ${count} ${name} of this account are left in place`);
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const unknown = args.filter((a) => !KNOWN_FLAGS.includes(a));
  if (unknown.length > 0) {
    throw new Error(`Unknown option: ${unknown.join(", ")}. Options: ${KNOWN_FLAGS.join(", ")}`);
  }
  const dryRun = args.includes("--dry-run");

  // Connecting normally creates missing collections and indexes. A dry run must not.
  if (dryRun) {
    mongoose.set("autoIndex", false);
    mongoose.set("autoCreate", false);
  }
  await connectDB(env.MONGODB_URI);

  const { host, name } = mongoose.connection;
  console.log(`${dryRun ? "DRY RUN — nothing will be changed" : "Seeding demo data"}`);
  console.log(`Database:   ${name} on ${host}`);
  console.log(
    usesFixtureEmbeddings
      ? "Embeddings: FIXTURE, because GEMINI_API_KEY is not set. Demo search will not work on a server that has a key."
      : `Embeddings: ${env.GEMINI_EMBEDDING_MODEL}`,
  );

  if (dryRun) {
    const docs = buildDemoDocuments();
    const conflicts = await findConflicts(docs);
    printCounts("Would delete (only documents marked isDemo)", await countExistingDemo());
    printCounts("Would create", countDocuments(docs));
    console.log(conflicts.length > 0 ? `\nBLOCKED: non-demo data already uses ${conflicts.join(", ")}` : "\nConflicts with real data: none");
  } else {
    const { deleted, created } = await seedDemo();
    printCounts("Deleted (only documents marked isDemo)", deleted);
    printCounts("Created", created);
  }

  if (args.includes("--remove-test-account")) await handleTestAccount(dryRun);

  console.log(`\nDemo logins: ${Object.values(DEMO_LOGIN_EMAILS).join(", ")} (need DEMO_MODE=true on the server)`);
}

main()
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => disconnectDB());
