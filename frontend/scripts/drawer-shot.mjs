// Screenshot of the demo canvas with the pve-01 device drawer open (Graphite theme).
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
    const canvases = await (await page.request.get(`${BASE}/api/canvases`)).json();
    await page.goto(`${BASE}/canvas/${canvases[0].id}`, { waitUntil: "networkidle" });
    await page.locator(".react-flow__node").first().waitFor({ state: "visible", timeout: 15_000 });
    await page.addStyleTag({ content: ".react-flow__attribution { display: none !important; }" });
    await page.waitForTimeout(800);
    for (let i = 0; i < 2; i++) {
      await page.locator(".react-flow__controls-fitview").click();
      await page.waitForTimeout(800);
    }
    await page.locator(".react-flow__node", { hasText: "pve-01" }).first().click();
    await page.getByRole("heading", { name: /pve-01/, level: 3 }).waitFor({ state: "visible", timeout: 10_000 });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: join(outDir, "canvas-drawer.png") });
    console.log("wrote docs/screenshots/canvas-drawer.png");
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
