// Screenshots of the /models catalog and the core-sw drawer front panel, in Graphite and Paper.
// Writes docs/screenshots/models-catalog.png and drawer-front-panel.png (Graphite) plus
// *-paper.png variants. Run `npm run build` first. Env: CHROMIUM_PATH (default /usr/bin/chromium).
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { BASE, chromiumPath, outDir, requireDist, signIn, startBackend } from "./harness.mjs";

requireDist();
const backend = await startBackend().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

const THEMES = [
  { id: "graphite", scheme: "dark", suffix: "" },
  { id: "paper", scheme: "light", suffix: "-paper" },
];

let browser;
let failed = false;
try {
  await mkdir(outDir, { recursive: true });
  browser = await chromium.launch({ executablePath: chromiumPath(), args: ["--no-sandbox"] });
  for (const t of THEMES) {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
      colorScheme: t.scheme,
    });
    try {
      await context.addInitScript((id) => localStorage.setItem("gridhaven.theme", id), t.id);
      const page = await context.newPage();
      await signIn(page);
      const put = await page.request.put(`${BASE}/api/settings/ui`, { data: { theme: t.id } });
      if (!put.ok()) throw new Error(`PUT /api/settings/ui failed: ${put.status()}`);

      await page.goto(`${BASE}/models/mikrotik-crs326-24g-2s`, { waitUntil: "networkidle" });
      await page.locator("svg.front-panel__svg").first().waitFor({ state: "visible", timeout: 15_000 });
      await page.waitForTimeout(500);
      await page.screenshot({ path: join(outDir, `models-catalog${t.suffix}.png`) });
      console.log(`wrote docs/screenshots/models-catalog${t.suffix}.png`);

      const canvases = await (await page.request.get(`${BASE}/api/canvases`)).json();
      await page.goto(`${BASE}/canvas/${canvases[0].id}`, { waitUntil: "networkidle" });
      await page.locator(".react-flow__node").first().waitFor({ state: "visible", timeout: 15_000 });
      await page.addStyleTag({ content: ".react-flow__attribution { display: none !important; }" });
      await page.waitForTimeout(800);
      for (let i = 0; i < 2; i++) {
        await page.locator(".react-flow__controls-fitview").click();
        await page.waitForTimeout(800);
      }
      await page.locator(".react-flow__node", { hasText: "core-sw" }).first().click();
      await page.getByRole("heading", { name: /core-sw/, level: 3 }).waitFor({ state: "visible", timeout: 10_000 });
      await page.locator("svg.front-panel__svg").first().waitFor({ state: "visible", timeout: 10_000 });
      await page.waitForTimeout(800);
      await page.screenshot({ path: join(outDir, `drawer-front-panel${t.suffix}.png`) });
      console.log(`wrote docs/screenshots/drawer-front-panel${t.suffix}.png`);
    } finally {
      await context.close();
    }
  }
} catch (err) {
  failed = true;
  console.error(err instanceof Error ? err.message : err);
} finally {
  if (browser) await browser.close();
  await backend.stop();
}
process.exit(failed ? 1 : 0);
