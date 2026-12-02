/* global document, window */
// One screenshot per sidebar page: every theme at 1440x900, plus Graphite at 390x844.
// Output: docs/screenshots/pages/<theme>/<slug>.jpg and pages/mobile/<slug>.jpg.
// Run `npm run build` first. Flags: --theme <id> and --page <slug> (repeatable). Env: CHROMIUM_PATH.
import { mkdir, readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { BASE, chromiumPath, outDir, requireDist, signIn, startBackend } from "./harness.mjs";
import { readNavPages, readThemeIds } from "./pages-list.mjs";

const MAX_BYTES = 25 * 1024 * 1024;
const root = join(outDir, "pages");

const argv = process.argv.slice(2);
const flag = (name) => argv.flatMap((a, i) => (a === `--${name}` && argv[i + 1] ? [argv[i + 1]] : []));

const allPages = readNavPages();
const allThemes = readThemeIds();
const wantThemes = flag("theme");
const wantPages = flag("page");
for (const t of wantThemes) if (!allThemes.includes(t)) throw new Error(`unknown theme ${t}`);
for (const p of wantPages) if (!allPages.some((x) => x.slug === p)) throw new Error(`unknown page ${p}`);
const themes = wantThemes.length ? allThemes.filter((t) => wantThemes.includes(t)) : allThemes;
const pages = wantPages.length ? allPages.filter((p) => wantPages.includes(p.slug)) : allPages;
const full = !wantThemes.length && !wantPages.length;
const mobile = full || wantThemes.includes("graphite");

requireDist();
const backend = await startBackend().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

const failures = [];
const notes = [];
let browser;
let fatal = false;

async function dirSize(dir) {
  let total = 0;
  let files = 0;
  for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      const r = await dirSize(p);
      total += r.total;
      files += r.files;
    } else {
      total += (await stat(p)).size;
      files += 1;
    }
  }
  return { total, files };
}

async function capture(page, canvasId, item, file, checkWidth) {
  const problems = [];
  const onConsole = (m) => m.type() === "error" && problems.push(`console error: ${m.text()}`);
  const onError = (e) => problems.push(`pageerror: ${e.message}`);
  page.on("console", onConsole);
  page.on("pageerror", onError);
  try {
    const path = item.slug === "canvas" && canvasId ? `/canvas/${canvasId}` : item.to;
    await page.goto(`${BASE}${path}`, { waitUntil: "networkidle" });
    if (item.slug === "canvas") {
      await page.locator(".react-flow__node").first().waitFor({ state: "visible", timeout: 15_000 });
    }
    await page
      .waitForFunction(() => !document.querySelector('[aria-busy="true"]'), null, { timeout: 10_000 })
      .catch(() => problems.push("aria-busy still set after 10 s"));
    await page.waitForTimeout(400);
    if (await page.locator('[role="alert"]:visible').count()) problems.push("visible role=alert");
    const empty = await page.evaluate(() => {
      const m = document.querySelector("main");
      return !m || m.children.length === 0 || !(m.textContent ?? "").trim();
    });
    if (empty) problems.push("main landmark is empty");
    const emptyHead = await page.evaluate(() => {
      const h = [...document.querySelectorAll("main h2, main h3")].find((e) => /^(No|Nothing)\b/.test(e.textContent ?? ""));
      return h ? h.textContent : "";
    });
    if (emptyHead) notes.push(`${item.slug} shows an empty state on the demo seed: "${emptyHead}"`);
    if (checkWidth) {
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (over > 0) problems.push(`horizontal overflow of ${over}px`);
    }
    await page.screenshot({ path: file, type: "jpeg", quality: 82 });
  } catch (err) {
    problems.push(err instanceof Error ? err.message : String(err));
  } finally {
    page.off("console", onConsole);
    page.off("pageerror", onError);
  }
  if (problems.length) failures.push(`${file.slice(root.length + 1)}: ${problems.join("; ")}`);
}

async function pass(label, themeId, viewport, folder, checkWidth) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    colorScheme: themeId === "paper" || themeId === "ink" ? "light" : "dark",
  });
  try {
    await context.addInitScript((t) => localStorage.setItem("gridhaven.theme", t), themeId);
    const page = await context.newPage();
    await signIn(page);
    const put = await page.request.put(`${BASE}/api/settings/ui`, { data: { theme: themeId } });
    if (!put.ok()) throw new Error(`PUT /api/settings/ui failed: ${put.status()}`);
    const canvases = await (await page.request.get(`${BASE}/api/canvases`)).json();
    await mkdir(join(root, folder), { recursive: true });
    for (const item of pages) {
      await capture(page, canvases[0]?.id, item, join(root, folder, `${item.slug}.jpg`), checkWidth);
    }
    const active = await page.evaluate(() => document.documentElement.dataset.theme);
    if (active !== themeId) failures.push(`${label}: expected theme ${themeId}, page has ${active}`);
    console.log(`done ${label}`);
  } finally {
    await context.close();
  }
}

try {
  if (full) await rm(root, { recursive: true, force: true });
  browser = await chromium.launch({ executablePath: chromiumPath(), args: ["--no-sandbox"] });

  // Run every check once so Services, Health and Alerts show states.
  const boot = await browser.newContext();
  try {
    const page = await boot.newPage();
    await signIn(page);
    const svc = await (await page.request.get(`${BASE}/api/services`)).json();
    await Promise.all(svc.map((r) => page.request.post(`${BASE}/api/checks/${r.check_id}/run`)));
  } finally {
    await boot.close();
  }

  for (const id of themes) await pass(id, id, { width: 1440, height: 900 }, id, false);
  if (mobile) await pass("mobile", "graphite", { width: 390, height: 844 }, "mobile", true);

  const { total, files } = await dirSize(root);
  if (total > MAX_BYTES) failures.push(`total size ${(total / 1048576).toFixed(1)} MB is over 25 MB`);
  for (const n of [...new Set(notes)]) console.log(`note: ${n}`);
  for (const f of failures) console.error(`FAIL ${f}`);
  console.log(
    `pages: ${pages.length}, themes: ${themes.length}, files: ${files}, size: ${(total / 1048576).toFixed(1)} MB, failures: ${failures.length}`,
  );
} catch (err) {
  fatal = true;
  console.error(err instanceof Error ? err.message : err);
} finally {
  if (browser) await browser.close();
  await backend.stop();
}
process.exit(fatal || failures.length ? 1 : 0);
