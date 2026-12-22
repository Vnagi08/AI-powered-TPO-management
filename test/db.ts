import { randomUUID } from "node:crypto";
import { connectDB, disconnectDB, mongoose } from "@tpo/db";
import { afterAll, beforeAll, beforeEach, inject } from "vitest";

/** Connects the test file to its own empty database and clears it before each test. */
export function useTestDb(): void {
  beforeAll(async () => {
    const uri = new URL(inject("mongoUri"));
    uri.pathname = `/test-${randomUUID()}`;
    await connectDB(uri.toString());
    // Unique indexes build in the background; wait so duplicate checks are reliable.
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  });

  beforeEach(async () => {
    await Promise.all(Object.values(mongoose.models).map((model) => model.deleteMany({})));
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await disconnectDB();
  });
}
