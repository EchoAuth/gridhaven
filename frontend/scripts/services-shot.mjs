/* global document, window */
// Screenshot of the Services page on the demo seed (Graphite), plus a 390 px overflow check.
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
  browser = await chromium.launch({ executablePath: chromiumPath(), args: ["--no-sandbox"] });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    colorScheme: "dark",
  });
  try {
    await context.addInitScript(() => localStorage.setItem("gridhaven.theme", "graphite"));
    const page = await context.newPage();
    await signIn(page);
    const put = await page.request.put(`${BASE}/api/settings/ui`, { data: { theme: "graphite" } });
    if (!put.ok()) throw new Error(`PUT /api/settings/ui failed: ${put.status()}`);

    // The demo has no results yet: run every check once so rows get a state and a first sample.
    const all = await (await page.request.get(`${BASE}/api/services`)).json();
    await Promise.all(all.map((r) => page.request.post(`${BASE}/api/checks/${r.check_id}/run`)));

    await page.goto(`${BASE}/services`, { waitUntil: "networkidle" });
    await page.locator(".svc-row[data-state]").first().waitFor({ state: "visible", timeout: 15_000 });
    await page.screenshot({ path: join(outDir, "services.png") });
    console.log("wrote docs/screenshots/services.png");

    await page.goto(`${BASE}/services?down=1`, { waitUntil: "networkidle" });
    const states = await page.locator(".svc-row[data-state]").evaluateAll((els) => els.map((e) => e.dataset.state));
    if (states.some((s) => s !== "down")) throw new Error(`Only down shows ${states.join(",")}`);
    console.log(`only down: ${states.length} rows`);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE}/services`, { waitUntil: "networkidle" });
    await page.locator(".svc-row[data-state]").first().waitFor({ state: "visible", timeout: 15_000 });
    const over = await page.evaluate(() => {
      const main = document.querySelector(".main");
      return {
        doc: document.documentElement.scrollWidth - window.innerWidth,
        main: main ? main.scrollWidth - main.clientWidth : 0,
      };
    });
    if (over.doc > 0 || over.main > 0) throw new Error(`horizontal overflow at 390: ${JSON.stringify(over)}`);
    console.log("no horizontal overflow at 390");
  } finally {
    await context.close();
  }
} catch (err) {
  failed = true;
  console.error(err instanceof Error ? err.message : err);
} finally {
  if (browser) await browser.close();
  await backend.stop();
}
process.exit(failed ? 1 : 0);
