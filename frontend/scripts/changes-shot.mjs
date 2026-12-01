// Screenshot of the demo canvas with the Map header strip and the Recent changes feed open (Graphite).
// Run `npm run build` first. Env: CHROMIUM_PATH (default /usr/bin/chromium).
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { BASE, chromiumPath, outDir, requireDist, signIn, sleep, startBackend } from "./harness.mjs";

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
    await context.addInitScript(() => {
      localStorage.setItem("gridhaven.theme", "graphite");
      localStorage.setItem("gridhaven.changes.open", "1");
    });
    const page = await context.newPage();
    await signIn(page);
    const put = await page.request.put(`${BASE}/api/settings/ui`, { data: { theme: "graphite" } });
    if (!put.ok()) throw new Error(`PUT /api/settings/ui failed: ${put.status()}`);
    const canvases = await (await page.request.get(`${BASE}/api/canvases`)).json();
    const id = canvases[0].id;

    // A finished scan and an IP change, so the strip and the feed show more than the seed.
    const scan = await page.request.post(`${BASE}/api/discovery/scans`, { data: { cidr: "127.0.0.1/32" } });
    if (!scan.ok()) throw new Error(`POST /api/discovery/scans failed: ${scan.status()}`);
    const jobId = (await scan.json()).id;
    for (let i = 0; i < 40; i++) {
      const job = await (await page.request.get(`${BASE}/api/discovery/scans/${jobId}`)).json();
      if (!["queued", "running"].includes(job.status)) break;
      await sleep(250);
    }
    const nodes = await (await page.request.get(`${BASE}/api/canvases/${id}/nodes`)).json();
    const nas = nodes.find((n) => n.label === "nas-01");
    const patch = await page.request.patch(`${BASE}/api/nodes/${nas.id}`, { data: { ip: "192.168.20.21" } });
    if (!patch.ok()) throw new Error(`PATCH node failed: ${patch.status()}`);

    await page.goto(`${BASE}/canvas/${id}`, { waitUntil: "networkidle" });
    await page.locator(".react-flow__node").first().waitFor({ state: "visible", timeout: 15_000 });
    await page.locator(".map-header").getByText(/^Scanned/).waitFor({ state: "visible", timeout: 10_000 });
    await page.getByRole("button", { name: /^Recent changes/ }).waitFor({ state: "visible" });
    await page.addStyleTag({ content: ".react-flow__attribution { display: none !important; }" });
    await page.waitForTimeout(800);
    for (let i = 0; i < 2; i++) {
      await page.locator(".react-flow__controls-fitview").click();
      await page.waitForTimeout(800);
    }
    await page.screenshot({ path: join(outDir, "canvas-header-changes.png") });
    console.log("wrote docs/screenshots/canvas-header-changes.png");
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
