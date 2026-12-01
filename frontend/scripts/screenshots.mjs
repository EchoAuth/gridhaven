// Takes README screenshots from the real app: a throwaway backend with demo data, driven by Chromium.
// Run `npm run build` first. Env: CHROMIUM_PATH (default /usr/bin/chromium).
import { createHash } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { BASE, chromiumPath, outDir, requireDist, signIn, startBackend } from "./harness.mjs";

requireDist();

const backend = await startBackend().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

let browser;
let failed = false;
try {
  await mkdir(outDir, { recursive: true });
  browser = await chromium.launch({
    executablePath: chromiumPath(),
    args: ["--no-sandbox"],
  });

  const THEME_IDS = ["graphite", "paper", "blueprint", "phosphor", "dusk", "slate-contrast", "ink"];

  const putTheme = (page, theme) =>
    page.request.put(`${BASE}/api/settings/ui`, { data: { theme } }).then((r) => {
      if (!r.ok()) throw new Error(`PUT /api/settings/ui failed: ${r.status()}`);
    });

  /** Reads one pixel of a PNG file by drawing it to a canvas in the page. */
  async function topLeftPixel(page, file) {
    const b64 = (await readFile(join(outDir, file))).toString("base64");
    /* global Image, OffscreenCanvas */
    return page.evaluate(async (data) => {
      const img = new Image();
      img.src = `data:image/png;base64,${data}`;
      await img.decode();
      const c = new OffscreenCanvas(img.width, img.height);
      const g = c.getContext("2d");
      g.drawImage(img, 0, 0);
      return Array.from(g.getImageData(0, 0, 1, 1).data);
    }, b64);
  }

  const hexRgb = (hex) => {
    const h = hex.trim().replace("#", "");
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  };

  /** A 1440x900 canvas shot and a real Export-menu PNG, both in one theme. */
  async function shootTheme(id) {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
      acceptDownloads: true,
    });
    try {
      await context.addInitScript((t) => localStorage.setItem("gridhaven.theme", t), id);
      const page = await context.newPage();
      await signIn(page);
      // The server setting wins after sign-in, so set it as well as localStorage.
      await putTheme(page, id);
      const canvases = await (await page.request.get(`${BASE}/api/canvases`)).json();
      await page.goto(`${BASE}/canvas/${canvases[0].id}`, { waitUntil: "networkidle" });
      await canvasReady(page);
      await page.waitForTimeout(1200);
      const active = await page.evaluate(() => document.documentElement.dataset.theme);
      if (active !== id) throw new Error(`expected theme ${id}, page has ${active}`);
      await page.screenshot({ path: join(outDir, `theme-${id}.png`) });
      console.log(`wrote docs/screenshots/theme-${id}.png`);

      await page.getByRole("button", { name: "Export", exact: true }).click();
      const [download] = await Promise.all([
        page.waitForEvent("download", { timeout: 60_000 }),
        page.getByRole("menuitem", { name: "Download PNG" }).click(),
      ]);
      await download.saveAs(join(outDir, `export-${id}.png`));
      console.log(`wrote docs/screenshots/export-${id}.png`);

      const token = await page.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue("--canvas-bg"),
      );
      const want = hexRgb(token);
      const got = await topLeftPixel(page, `export-${id}.png`);
      if (want.some((v, i) => Math.abs(v - got[i]) > 8)) {
        throw new Error(`export-${id}.png top-left is rgb(${got.slice(0, 3)}), canvas-bg is ${token.trim()}`);
      }
    } finally {
      await context.close();
    }
  }

  async function shoot(theme, viewport, file, path, ready) {
    const context = await browser.newContext({
      viewport,
      deviceScaleFactor: 1,
      colorScheme: theme,
    });
    try {
      await context.addInitScript((t) => localStorage.setItem("gridhaven.theme", t), theme);
      const page = await context.newPage();
      await signIn(page);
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

  for (const id of THEME_IDS) await shootTheme(id);
  const hashes = new Map();
  for (const id of THEME_IDS) {
    const h = createHash("sha256").update(await readFile(join(outDir, `theme-${id}.png`))).digest("hex");
    if (hashes.has(h)) throw new Error(`theme-${id}.png is identical to theme-${hashes.get(h)}.png`);
    hashes.set(h, id);
  }
  // Leave the throwaway server on "system", as it was found.
  const reset = await browser.newContext();
  try {
    const page = await reset.newPage();
    await signIn(page);
    await putTheme(page, "system");
  } finally {
    await reset.close();
  }
} catch (err) {
  failed = true;
  console.error(err instanceof Error ? err.message : err);
} finally {
  if (browser) await browser.close();
  await backend.stop();
}
process.exit(failed ? 1 : 0);
