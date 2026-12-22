import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const src = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// Resolve workspace packages to source, so tests don't depend on a prior build.
const alias = {
  "@tpo/db": src("./packages/db/src/index.ts"),
  "@tpo/shared": src("./packages/shared/src/index.ts"),
};

// Provider keys are blank on purpose: dotenv never overrides a variable that is already
// set, so a developer's own .env can't make tests send email or call a real service.
const env = {
  NODE_ENV: "test",
  MONGODB_URI: "mongodb://unused",
  REDIS_URL: "redis://unused",
  CLIENT_ORIGIN: "http://localhost:5173",
  JWT_ACCESS_SECRET: "test-access-secret-test-access-secret",
  JWT_REFRESH_SECRET: "test-refresh-secret-test-refresh-secret",
  CLOUDINARY_CLOUD_NAME: "",
  CLOUDINARY_API_KEY: "",
  CLOUDINARY_API_SECRET: "",
  RESEND_API_KEY: "",
  GMAIL_USER: "",
  GMAIL_APP_PASSWORD: "",
  SENTRY_DSN_SERVER: "",
  SENTRY_DSN_WORKER: "",
};

const shared = {
  globalSetup: src("./test/mongo.globalSetup.ts"),
  testTimeout: 15_000,
};

export default defineConfig({
  test: {
    projects: [
      {
        resolve: { alias },
        test: {
          ...shared,
          name: "server",
          include: ["apps/server/test/**/*.test.ts"],
          setupFiles: src("./apps/server/test/setup.ts"),
          env: { ...env, GEMINI_API_KEY: "" },
        },
      },
      {
        resolve: { alias },
        test: {
          ...shared,
          name: "ai-worker",
          include: ["apps/ai-worker/test/**/*.test.ts"],
          setupFiles: src("./apps/ai-worker/test/setup.ts"),
          env: { ...env, GEMINI_API_KEY: "test-key", DRY_RUN: "false", AI_FALLBACK_MODEL: "" },
        },
      },
    ],
  },
});
