// Shared by screenshots.mjs and check-layout.mjs: a throwaway backend with the demo seed.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const dist = join(root, "frontend", "dist");
export const outDir = join(root, "docs", "screenshots");
export const PORT = 8765;
export const BASE = `http://127.0.0.1:${PORT}`;
export const CREDS = { username: "admin", password: "screenshots-demo-pass" };

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function requireDist() {
  if (!existsSync(join(dist, "index.html"))) {
    console.error("frontend/dist/index.html is missing: run npm run build first");
    process.exit(1);
  }
}

export async function waitHealthy(server) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error("backend exited before becoming healthy");
    try {
      if ((await fetch(`${BASE}/api/health`)).status === 200) return;
    } catch {
      /* not up yet */
    }
    await sleep(300);
  }
  throw new Error("backend did not become healthy within 30 s");
}

// Interpreter: $PYTHON, else the repo .venv, else python on PATH (python3 as a last resort).
export function findPython() {
  if (process.env.PYTHON) return process.env.PYTHON;
  const venv = join(root, ".venv", "bin", "python");
  if (existsSync(venv)) return venv;
  const dirs = (process.env.PATH ?? "").split(":");
  for (const name of ["python", "python3"]) {
    if (dirs.some((d) => d && existsSync(join(d, name)))) return name;
  }
  return "python";
}

/** Starts the backend on a fresh data dir with the demo seed; `stop()` cleans everything up. */
export async function startBackend() {
  const tmp = await mkdtemp(join(tmpdir(), "gridhaven-shots-"));
  const server = spawn(
    findPython(),
    ["-m", "uvicorn", "gridhaven.main:create_app", "--factory", "--port", String(PORT)],
    {
      cwd: join(root, "backend"),
      env: {
        ...process.env,
        GRIDHAVEN_DATA_DIR: tmp,
        GRIDHAVEN_SECRET_KEY: "screenshots",
        GRIDHAVEN_SEED_DEMO: "true",
        GRIDHAVEN_CHECKS_ENABLED: "false",
        GRIDHAVEN_STATIC_DIR: dist,
      },
      stdio: "ignore",
    },
  );
  async function stop() {
    server.kill("SIGTERM");
    await sleep(500);
    if (server.exitCode === null) server.kill("SIGKILL");
    await rm(tmp, { recursive: true, force: true });
  }
  try {
    await waitHealthy(server);
  } catch (err) {
    await stop();
    throw err;
  }
  return { server, stop };
}

/** Creates the admin on first use, then signs in (409 means setup is done). */
export async function signIn(page) {
  let res = await page.request.post(`${BASE}/api/auth/setup`, { data: CREDS });
  if (res.status() === 409) res = await page.request.post(`${BASE}/api/auth/login`, { data: CREDS });
  if (!res.ok()) throw new Error(`auth failed: ${res.status()}`);
}

export const chromiumPath = () => process.env.CHROMIUM_PATH || "/usr/bin/chromium";
