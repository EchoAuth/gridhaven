// Takes README screenshots from the real app: a throwaway backend with demo data, driven by Chromium.
// Run `npm run build` first. Env: CHROMIUM_PATH (default /usr/bin/chromium).
import { mkdir } from "node:fs/promises";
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
} catch (err) {
  failed = true;
  console.error(err instanceof Error ? err.message : err);
} finally {
  if (browser) await browser.close();
  await backend.stop();
}
process.exit(failed ? 1 : 0);
