// Fails when the demo canvas, freshly auto-laid-out, has overlapping nodes or zones.
// Run `npm run build` first. Env: CHROMIUM_PATH (default /usr/bin/chromium).
// Flags: --shot <file> names the screenshot in docs/screenshots (default canvas-layout-after.png);
//        --no-fail writes the screenshot and prints offenders but exits 0 (for a "before" shot).
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { BASE, chromiumPath, outDir, requireDist, signIn, startBackend } from "./harness.mjs";

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const shot = argv.includes("--shot") ? argv[argv.indexOf("--shot") + 1] : "canvas-layout-after.png";
const TOL = 1;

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
  await context.addInitScript(() => localStorage.setItem("gridhaven.theme", "dark"));
  const page = await context.newPage();
  await signIn(page);
  const canvases = await (await page.request.get(`${BASE}/api/canvases`)).json();
  const detail = await (await page.request.get(`${BASE}/api/canvases/${canvases[0].id}`)).json();
  const zoneOf = new Map(detail.nodes.map((n) => [`n-${n.id}`, n.zone_id == null ? null : `z-${n.zone_id}`]));
  const label = new Map([
    ...detail.nodes.map((n) => [`n-${n.id}`, n.label]),
    ...detail.zones.map((z) => [`z-${z.id}`, z.name]),
  ]);

  await page.goto(`${BASE}/canvas/${detail.id}`, { waitUntil: "networkidle" });
  await page.waitForFunction(
    (n) => document.querySelectorAll(".react-flow__node-device").length === n,
    detail.nodes.length,
    { timeout: 15_000 },
  );

  /* global document */
  const read = () =>
    page.evaluate(() => {
      const rect = (el) => {
        const r = el.getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height };
      };
      const pick = (sel) =>
        Object.fromEntries([...document.querySelectorAll(sel)].map((el) => [el.getAttribute("data-id"), rect(el)]));
      return { devices: pick(".react-flow__node-device"), zones: pick(".react-flow__node-zone") };
    });

  // Wait for the layout and the fit to settle: zones sized, and nothing moving for half a second.
  let rects = await read();
  let stableSince = Date.now();
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    await page.waitForTimeout(100);
    const next = await read();
    if (JSON.stringify(next) !== JSON.stringify(rects)) {
      rects = next;
      stableSince = Date.now();
    } else if (Date.now() - stableSince > 500 && Object.values(rects.zones).every((z) => z.w > 1 && z.h > 1)) {
      break;
    }
  }

  const hit = (a, b) =>
    a.x < b.x + b.w - TOL && b.x < a.x + a.w - TOL && a.y < b.y + b.h - TOL && b.y < a.y + a.h - TOL;
  const inside = (a, z) =>
    a.x >= z.x - TOL && a.y >= z.y - TOL && a.x + a.w <= z.x + z.w + TOL && a.y + a.h <= z.y + z.h + TOL;
  const offenders = [];
  const add = (rule, a, b) => offenders.push({ rule, a: label.get(a) ?? a, b: label.get(b) ?? b });

  const dev = Object.entries(rects.devices);
  const zon = Object.entries(rects.zones);
  for (let i = 0; i < dev.length; i++)
    for (let j = i + 1; j < dev.length; j++)
      if (hit(dev[i][1], dev[j][1])) add("devices overlap", dev[i][0], dev[j][0]);
  for (let i = 0; i < zon.length; i++)
    for (let j = i + 1; j < zon.length; j++)
      if (hit(zon[i][1], zon[j][1])) add("zones overlap", zon[i][0], zon[j][0]);
  for (const [id, r] of dev) {
    const own = zoneOf.get(id);
    if (own && rects.zones[own] && !inside(r, rects.zones[own])) add("device outside its zone", id, own);
    for (const [zid, z] of zon) if (zid !== own && hit(r, z)) add("device on another zone", id, zid);
  }
  if (dev.length !== detail.nodes.length) offenders.push({ rule: "device count", a: String(dev.length), b: String(detail.nodes.length) });

  await page.addStyleTag({ content: ".react-flow__attribution { display: none !important; }" });
  await page.screenshot({ path: join(outDir, shot) });
  console.log(`wrote docs/screenshots/${shot}`);

  if (offenders.length === 0) {
    console.log("layout ok");
  } else {
    console.table(offenders);
    failed = !flag("--no-fail");
  }
} catch (err) {
  failed = true;
  console.error(err instanceof Error ? err.message : err);
} finally {
  if (browser) await browser.close();
  await backend.stop();
}
process.exit(failed ? 1 : 0);
