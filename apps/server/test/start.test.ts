import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const script = fileURLToPath(new URL("../../../scripts/start.mjs", import.meta.url));
const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

const STAYS_UP = `console.log("pid", process.pid); setInterval(() => {}, 1000);`;

/** Runs the real start script on stand-in processes. */
function start(files: { api: string; worker: string }) {
  const cwd = mkdtempSync(path.join(tmpdir(), "tpo-start-"));
  dirs.push(cwd);
  for (const [file, code] of [["apps/server/dist/server.js", files.api], ["apps/ai-worker/dist/worker.js", files.worker]] as const) {
    mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
    writeFileSync(path.join(cwd, file), code);
  }
  const child = spawn(process.execPath, [script], { cwd });
  let output = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => (output += chunk));
  const exit = new Promise<{ code: number | null; pids: number[]; output: string }>((resolve) =>
    child.on("close", (code) => resolve({ code, output, pids: [...output.matchAll(/pid (\d+)/g)].map((m) => Number(m[1])) })),
  );
  return { child, exit, output: () => output };
}

const isRunning = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

describe("scripts/start.mjs", () => {
  it.each([
    ["worker crashes", { api: STAYS_UP, worker: `setTimeout(() => process.exit(3), 1000)` }, 3],
    ["API crashes", { api: `setTimeout(() => { throw new Error("boom") }, 1000)`, worker: STAYS_UP }, 1],
    ["worker exits cleanly", { api: STAYS_UP, worker: `setTimeout(() => {}, 1000)` }, 1],
  ])("stops everything with an error code when the %s", async (_name, files, code) => {
    const result = await start(files).exit;
    expect(result.code).toBe(code);
    expect(result.pids).toHaveLength(1);
    expect(isRunning(result.pids[0]!)).toBe(false);
  });

  // Windows has no SIGTERM to forward; CI and Render run Linux.
  it.skipIf(process.platform === "win32")("passes SIGTERM on and exits cleanly", async () => {
    const { child, exit, output } = start({ api: STAYS_UP, worker: STAYS_UP });
    await expect.poll(() => output().match(/pid/g)?.length, { timeout: 10_000 }).toBe(2);
    child.kill("SIGTERM");
    const result = await exit;
    expect(result.code).toBe(0);
    expect(result.pids.filter(isRunning)).toEqual([]);
  });
});
