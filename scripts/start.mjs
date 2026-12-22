// Runs the API and the AI worker as one service: `node scripts/start.mjs` from the repo root.
// If either process exits, the other is stopped and this exits too, so the host (Render)
// restarts both. A shell `worker & server` would leave a crashed worker down for good.
import { spawn } from "node:child_process";

const STOP_TIMEOUT_MS = 10_000;

const children = Object.entries({
  api: "apps/server/dist/server.js",
  worker: "apps/ai-worker/dist/worker.js",
}).map(([name, file]) => ({ name, child: spawn(process.execPath, [file], { stdio: "inherit" }) }));

const running = new Set(children);
let exitCode;

/** The first call decides the exit code; later ones come from the processes being stopped. */
function stop(code) {
  if (exitCode !== undefined) return;
  exitCode = code;
  for (const { child } of running) child.kill("SIGTERM");
  setTimeout(() => {
    for (const { child } of running) child.kill("SIGKILL");
  }, STOP_TIMEOUT_MS).unref();
}

for (const entry of children) {
  entry.child.on("exit", (code, signal) => {
    running.delete(entry);
    if (exitCode === undefined) {
      console.error(`[start] ${entry.name} exited (${signal ?? `code ${code}`}), stopping the service`);
    }
    // Neither process should ever finish by itself, so a clean exit is a failure as well.
    stop(code || 1);
    if (running.size === 0) process.exit(exitCode);
  });
}

// Sent by the host on a deploy or restart.
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => stop(0));
