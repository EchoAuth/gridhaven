// Takes README screenshots from the real app: a throwaway backend with demo data, driven by Chromium.
// Run `npm run build` first. Env: CHROMIUM_PATH (default /usr/bin/chromium).
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const dist = join(root, "frontend", "dist");
const outDir = join(root, "docs", "screenshots");
const PORT = 8765;
const BASE = `http://127.0.0.1:${PORT}`;

if (!existsSync(join(dist, "index.html"))) {
  console.error("frontend/dist/index.html is missing: run npm run build first");
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitHealthy(server) {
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
function findPython() {
  if (process.env.PYTHON) return process.env.PYTHON;
  const venv = join(root, ".venv", "bin", "python");
  if (existsSync(venv)) return venv;
  const dirs = (process.env.PATH ?? "").split(":");
  for (const name of ["python", "python3"]) {
    if (dirs.some((d) => d && existsSync(join(d, name)))) return name;
  }
  return "python";
}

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

let browser;
let failed = false;
try {
  await waitHealthy(server);
  await mkdir(outDir, { recursive: true });
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });

  async function shoot(theme, viewport, file, path, ready) {
    const context = await browser.newContext({
      viewport,
      deviceScaleFactor: 1,
      colorScheme: theme,
    });
    try {
      await context.addInitScript((t) => localStorage.setItem("gridhaven.theme", t), theme);
      const page = await context.newPage();
      const creds = { username: "admin", password: "screenshots-demo-pass" };
      let res = await page.request.post(`${BASE}/api/auth/setup`, { data: creds });
      // The admin exists after the first context: sign in instead (409 means setup is done).
      if (res.status() === 409) res = await page.request.post(`${BASE}/api/auth/login`, { data: creds });
      if (!res.ok()) throw new Error(`auth failed: ${res.status()}`);
      const canvases = await (await page.request.get(`${BASE}/api/canvases`)).json();
      const pages = await (await page.request.get(`${BASE}/api/pages`)).json();
      const target = path({ canvas: canvases[0], doc: pages[0] });
      await page.goto(`${BASE}${target}`, { waitUntil: "networkidle" });
      await ready(page);
      await page.waitForTimeout(1200);
      await page.screenshot({ path: join(outDir, file) });
      console.log(`wrote docs/screenshots/${file}`);
    } finally {
      await context.close();
    }
  }

  const canvasReady = async (page) => {
    await page.locator(".react-flow__node").first().waitFor({ state: "visible", timeout: 15_000 });
    // A saved viewport skips the automatic fit: fit explicitly, and drop the attribution badge.
    await page.addStyleTag({ content: ".react-flow__attribution { display: none !important; }" });
    await page.waitForTimeout(800);
    // Fit twice: the first pass can run before the viewport size has settled.
    for (let i = 0; i < 2; i++) {
      await page.locator(".react-flow__controls-fitview").click();
      await page.waitForTimeout(800);
    }
    // On a phone the app's minimum zoom keeps part of the canvas off screen: scale the
    // viewport layer down further, for the screenshot only, until every node is visible.
    /* global document, DOMMatrix, getComputedStyle */
    await page.evaluate(() => {
      const vp = document.querySelector(".react-flow__viewport");
      const pane = document.querySelector(".react-flow");
      if (!vp || !pane) return;
      const box = pane.getBoundingClientRect();
      const rects = [...document.querySelectorAll(".react-flow__node")].map((n) => n.getBoundingClientRect());
      const left = Math.min(...rects.map((r) => r.left));
      const right = Math.max(...rects.map((r) => r.right));
      if (left >= box.left + 8 && right <= box.right - 8) return;
      const k = Math.min(1, (box.width - 32) / (right - left));
      const m = new DOMMatrix(getComputedStyle(vp).transform);
      const cx = (left + right) / 2 - box.left;
      const ncx = box.width / 2;
      vp.style.transform = `translate(${ncx - (cx - m.e) * k}px, ${m.f * k + (box.height * (1 - k)) / 2}px) scale(${m.a * k})`;
    });
    await page.waitForTimeout(300);
  };
  const docsReady = async (page) => {
    await page.locator("main h1, main h2").first().waitFor({ state: "visible", timeout: 15_000 });
  };
  const settingsReady = async (page) => {
    await page.locator("main h1, main h2").first().waitFor({ state: "visible", timeout: 15_000 });
    // The throwaway data dir changes every run: show a stable path instead.
    /* global NodeFilter */
    await page.evaluate((prefix) => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        n.nodeValue = n.nodeValue.replace(new RegExp(`\\S*${prefix}\\S*`, "g"), "/var/lib/gridhaven");
      }
    }, "gridhaven-shots-");
  };

  const desktop = { width: 1440, height: 900 };
  for (const theme of ["dark", "light"]) {
    await shoot(theme, desktop, `canvas-${theme}.png`, (d) => `/canvas/${d.canvas.id}`, canvasReady);
    await shoot(theme, desktop, `docs-${theme}.png`, (d) => `/docs/${d.doc.slug}`, docsReady);
    await shoot(theme, desktop, `settings-${theme}.png`, () => "/settings", settingsReady);
  }
  await shoot(
    "dark",
    { width: 390, height: 844 },
    "mobile-dark.png",
    (d) => `/canvas/${d.canvas.id}`,
    canvasReady,
  );
} catch (err) {
  failed = true;
  console.error(err instanceof Error ? err.message : err);
} finally {
  if (browser) await browser.close();
  server.kill("SIGTERM");
  await sleep(500);
  if (server.exitCode === null) server.kill("SIGKILL");
  await rm(tmp, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
