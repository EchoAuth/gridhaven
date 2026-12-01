// Fails when the demo canvas, freshly auto-laid-out, has overlapping nodes or zones.
// Run `npm run build` first. Env: CHROMIUM_PATH (default /usr/bin/chromium).
// Flags: --shot <file> names the screenshot in docs/screenshots (default canvas-layout-after.png);
//        --labels presses t and checks label pills against nodes and each other;
//        --style curved|orthogonal sets the link style first (default curved); orthogonal adds a right-angle rule;
//        --collapse collapses the first zone with children, checks links re-anchor, saves and reloads (shot canvas-zone-collapsed.png);
//        --lod zooms to the far, mid and detail levels and checks the rules, a fixed card footprint, and what each level shows (shots canvas-lod-far.png, canvas-lod-detail.png);
//        --no-fail writes the screenshot and prints offenders but exits 0 (for a "before" shot).
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { BASE, chromiumPath, outDir, requireDist, signIn, startBackend } from "./harness.mjs";

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const shot = argv.includes("--shot") ? argv[argv.indexOf("--shot") + 1] : "canvas-layout-after.png";
const linkStyle = argv.includes("--style") ? argv[argv.indexOf("--style") + 1] : "curved";
if (linkStyle !== "curved" && linkStyle !== "orthogonal") {
  console.error(`--style must be curved or orthogonal, got ${linkStyle}`);
  process.exit(1);
}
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
  const put = await page.request.put(`${BASE}/api/settings/ui`, { data: { link_style: linkStyle } });
  if (!put.ok()) throw new Error(`could not set link style: ${put.status()}`);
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

  /* global document, getComputedStyle */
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

  // Faceplate and zone styling rules.
  const style = await page.evaluate(() => {
    const r = (el) => {
      const b = el.getBoundingClientRect();
      return { x: b.left, y: b.top, w: b.width, h: b.height };
    };
    const lineColour = (() => {
      const probe = document.createElement("i");
      probe.style.borderTop = "1.5px solid var(--line)";
      document.body.appendChild(probe);
      const c = getComputedStyle(probe).borderTopColor;
      probe.remove();
      return c;
    })();
    const cards = [...document.querySelectorAll(".faceplate")].map((card) => ({
      id: card.closest(".react-flow__node")?.getAttribute("data-id"),
      rect: r(card),
      border: getComputedStyle(card).borderTopColor,
      dot: card.querySelector(".faceplate__status") ? r(card.querySelector(".faceplate__status")) : null,
      texts: [...card.querySelectorAll(".faceplate__label, .faceplate__sub")].map(r),
      chips: [...card.querySelectorAll(".faceplate__chip")].map(r),
    }));
    const zoneStyles = [...document.querySelectorAll(".flow-zone")].map((z) => getComputedStyle(z).borderTopStyle);
    return { cards, zoneStyles, lineColour };
  });
  for (const c of style.cards) {
    const name = label.get(c.id) ?? c.id;
    if (c.dot && c.texts.some((t) => hit(c.dot, t))) add("status covers text", name, "status dot");
    if (c.border === style.lineColour) add("type outline", name, "border equals --line");
    for (const ch of c.chips)
      if (ch.x < c.rect.x - TOL || ch.x + ch.w > c.rect.x + c.rect.w + TOL) add("chip overflow", name, "chip past card");
  }
  for (const st of style.zoneStyles) if (st === "dashed") add("dashed zone", "zone", "border-style dashed");
  const pve = style.cards.find((c) => label.get(c.id) === "pve-01");
  if (pve && pve.chips.length < 2) add("chip overflow", "pve-01", `${pve.chips.length} service chips, expected 2`);

  // Handles stay invisible until a node is hovered.
  await page.mouse.move(0, 0);
  await page.waitForTimeout(300);
  const visibleHandles = await page.evaluate(
    () => [...document.querySelectorAll(".flow-handle")].filter((h) => Number(getComputedStyle(h).opacity) > 0).length,
  );
  if (visibleHandles > 0) offenders.push({ rule: "visible handle", a: String(visibleHandles), b: "at rest" });
  await page.mouse.move(0, 0);
  const firstNode = page.locator(".react-flow__node-device").first();
  await firstNode.hover();
  await page.waitForTimeout(300);
  const hoverShown = await firstNode.evaluate(
    (n) => [...n.querySelectorAll(".flow-handle")].filter((h) => Number(getComputedStyle(h).opacity) === 1).length,
  );
  if (hoverShown !== 2) offenders.push({ rule: "visible handle", a: `${hoverShown} on hover`, b: "expected 2" });
  await page.mouse.move(0, 0);
  await page.waitForTimeout(300);

  // Links: one stroke weight, no arrowheads, bottom-to-top, behind the cards.
  const arrowheads = await page.evaluate(
    () =>
      [...document.querySelectorAll(".react-flow__edge path[marker-end], .react-flow__edge path[marker-start]")].filter(
        (p) => (p.getAttribute("marker-end") || p.getAttribute("marker-start") || "").trim() !== "",
      ).length,
  );
  if (arrowheads > 0) offenders.push({ rule: "arrowhead", a: String(arrowheads), b: "expected 0" });

  // No link runs through a card that is not one of its own ends.
  const edgePoints = await page.evaluate(() =>
    [...document.querySelectorAll(".react-flow__edge")].map((g) => {
      const p = g.querySelector(".react-flow__edge-path");
      const len = p.getTotalLength();
      const m = p.getScreenCTM();
      const pts = [];
      for (let at = 0; at <= len + 4; at += 4) {
        const q = p.getPointAtLength(Math.min(at, len));
        pts.push({ x: m.a * q.x + m.c * q.y + m.e, y: m.b * q.x + m.d * q.y + m.f });
      }
      return { id: g.getAttribute("data-id"), pts };
    }),
  );
  const linksById = new Map(detail.links.map((l) => [`l-${l.id}`, l]));
  for (const e of edgePoints) {
    const l = linksById.get(e.id);
    const own = l ? [`n-${l.source_id}`, `n-${l.target_id}`] : [];
    for (const [nid, r] of dev) {
      if (own.includes(nid)) continue;
      const inner = { x: r.x + TOL, y: r.y + TOL, w: r.w - 2 * TOL, h: r.h - 2 * TOL };
      if (e.pts.some((q) => q.x > inner.x && q.x < inner.x + inner.w && q.y > inner.y && q.y < inner.y + inner.h))
        add("edge-through-node", e.id, nid);
    }
  }

  if (linkStyle === "orthogonal") {
    const paths = await page.evaluate(() =>
      [...document.querySelectorAll(".react-flow__edge")].map((g) => ({
        id: g.getAttribute("data-id"),
        d: g.querySelector(".react-flow__edge-path")?.getAttribute("d") ?? "",
      })),
    );
    for (const { id, d } of paths) {
      if (/C/i.test(d)) {
        add("non-orthogonal edge", id, "bezier C command");
        continue;
      }
      let cur = null;
      for (const m of d.matchAll(/([MLQ])\s*([-\d.]+)[, ]([-\d.]+)(?:\s+([-\d.]+)[, ]([-\d.]+))?/g)) {
        const [, cmd, a, b, c, e] = m;
        const end = cmd === "Q" ? { x: Number(c), y: Number(e) } : { x: Number(a), y: Number(b) };
        if (cmd === "L" && cur && Math.abs(end.x - cur.x) >= 0.5 && Math.abs(end.y - cur.y) >= 0.5)
          add("non-orthogonal edge", id, `diagonal L to ${end.x},${end.y}`);
        cur = end;
      }
    }
  }

  const edgeInfo = await page.evaluate(() =>
    [...document.querySelectorAll(".react-flow__edge")].map((g) => {
      const p = g.querySelector(".react-flow__edge-path");
      const len = p.getTotalLength();
      const m = p.getScreenCTM();
      const pt = (at) => {
        const q = p.getPointAtLength(at);
        return { x: m.a * q.x + m.c * q.y + m.e, y: m.b * q.x + m.d * q.y + m.f };
      };
      return { id: g.getAttribute("data-id"), width: getComputedStyle(p).strokeWidth, start: pt(0), end: pt(len) };
    }),
  );
  if (edgeInfo.length !== detail.links.length)
    offenders.push({ rule: "edge count", a: String(edgeInfo.length), b: String(detail.links.length) });
  const linkById = new Map(detail.links.map((l) => [`l-${l.id}`, l]));
  for (const e of edgeInfo) {
    if (e.width !== "1.5px") add("edge stroke", e.id, e.width);
    const l = linkById.get(e.id);
    const src = l && rects.devices[`n-${l.source_id}`];
    const tgt = l && rects.devices[`n-${l.target_id}`];
    if (!src || !tgt) continue;
    if (e.start.y < src.y + src.h - 6) add("edge direction", `${e.id} start`, "above source bottom");
    if (e.end.y > tgt.y + 6) add("edge direction", `${e.id} end`, "below target top");
  }

  const stacking = await page.evaluate(() => {
    const z = (el) => {
      const v = getComputedStyle(el).zIndex;
      return v === "auto" ? 0 : Number(v);
    };
    const edgeZ = [".react-flow__edges", ".react-flow__edges > svg", ".react-flow__edge"]
      .flatMap((s) => [...document.querySelectorAll(s)])
      .map(z);
    const nodeZ = [...document.querySelectorAll(".react-flow__node-device")].map(z);
    const covered = [...document.querySelectorAll(".react-flow__node-device")].filter((n) => {
      const r = n.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !top || !n.contains(top);
    }).length;
    return { edgeMax: Math.max(0, ...edgeZ), nodeMin: Math.min(...nodeZ), covered };
  });
  if (stacking.edgeMax >= stacking.nodeMin)
    offenders.push({ rule: "edges above nodes", a: `edge z ${stacking.edgeMax}`, b: `node z ${stacking.nodeMin}` });
  if (stacking.covered > 0) offenders.push({ rule: "edges above nodes", a: `${stacking.covered} covered`, b: "at centre" });

  // Share view: no session, hover a device, no handle shows.
  const created = await page.request.post(`${BASE}/api/share`);
  if (!created.ok()) throw new Error(`share enable failed: ${created.status()}`);
  const { key } = await created.json();
  try {
    const anon = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "dark" });
    const sp = await anon.newPage();
    await sp.goto(`${BASE}/share/${key}/canvas/${detail.id}`, { waitUntil: "networkidle" });
    await sp.waitForFunction(
      (n) => document.querySelectorAll(".react-flow__node-device").length === n,
      detail.nodes.length,
      { timeout: 15_000 },
    );
    await sp.locator(".react-flow__node-device").first().hover();
    await sp.waitForTimeout(300);
    const shared = await sp.evaluate(() => ({
      total: document.querySelectorAll(".flow-handle").length,
      shown: [...document.querySelectorAll(".flow-handle")].filter((h) => Number(getComputedStyle(h).opacity) > 0).length,
    }));
    if (shared.total === 0) offenders.push({ rule: "share handle", a: "no handles found", b: "expected some" });
    if (shared.shown > 0) offenders.push({ rule: "share handle", a: `${shared.shown} visible`, b: "expected 0" });
    await anon.close();
  } finally {
    await page.request.delete(`${BASE}/api/share`);
  }

  if (flag("--labels")) {
    const pillCount = () => page.evaluate(() => document.querySelectorAll(".flow-pill").length);
    await page.evaluate(() => localStorage.removeItem("gridhaven.canvas.labels"));
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForFunction(
      (n) => document.querySelectorAll(".react-flow__node-device").length === n,
      detail.nodes.length,
      { timeout: 15_000 },
    );
    await page.waitForTimeout(300);
    const atRest = await pillCount();
    if (atRest !== 0) add("label at rest", String(atRest), "expected 0");

    // Hover the midpoint of the first edge that carries a label or speed.
    const labelled = new Set(detail.links.filter((l) => l.label || l.speed_mbps).map((l) => `l-${l.id}`));
    const mid = await page.evaluate((ids) => {
      const g = [...document.querySelectorAll(".react-flow__edge")].find((e) => ids.includes(e.getAttribute("data-id")));
      if (!g) return null;
      const p = g.querySelector(".react-flow__edge-path");
      const m = p.getScreenCTM();
      const q = p.getPointAtLength(p.getTotalLength() / 2);
      return { x: m.a * q.x + m.c * q.y + m.e, y: m.b * q.x + m.d * q.y + m.f };
    }, [...labelled]);
    if (mid) {
      await page.mouse.move(mid.x, mid.y);
      await page.waitForTimeout(300);
      const hovered = await pillCount();
      if (hovered !== 1) add("label on hover", String(hovered), "expected 1");
      await page.mouse.move(2, 2);
      await page.waitForTimeout(300);
    } else add("label on hover", "no labelled edge", "expected one");

    await page.keyboard.press("t");
    await page.waitForTimeout(300);
    const { pills, nodes, unplaced } = await page.evaluate(() => {
      const r = (el) => {
        const b = el.getBoundingClientRect();
        return { x: b.left, y: b.top, w: b.width, h: b.height, t: el.textContent.trim() };
      };
      return {
        pills: [...document.querySelectorAll(".flow-pill")].map(r),
        nodes: [...document.querySelectorAll(".react-flow__node-device")].map(r),
        unplaced: Number(document.querySelector(".react-flow")?.getAttribute("data-label-unplaced") ?? "0"),
      };
    });
    const expected = labelled.size - unplaced;
    if (pills.length < 1 || pills.length !== expected) add("label count", String(pills.length), `expected ${expected}`);
    for (let i = 0; i < pills.length; i++) {
      for (const n of nodes) if (hit(pills[i], n)) add("label on node", pills[i].t, n.t);
      for (let j = i + 1; j < pills.length; j++)
        if (hit(pills[i], pills[j])) add("labels overlap", pills[i].t, pills[j].t);
    }
    console.log(`${pills.length} labels checked`);

    await page.reload({ waitUntil: "networkidle" });
    await page.waitForTimeout(500);
    const persisted = await pillCount();
    if (persisted < 1) add("label persist", String(persisted), "expected pills after reload");
    await page.addStyleTag({ content: ".react-flow__attribution { display: none !important; }" });
    await page.screenshot({ path: join(outDir, "canvas-labels.png") });
    console.log("wrote docs/screenshots/canvas-labels.png");
    await page.keyboard.press("t");
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForTimeout(500);
  }

  await page.addStyleTag({ content: ".react-flow__attribution { display: none !important; }" });
  await page.screenshot({ path: join(outDir, shot) });
  console.log(`wrote docs/screenshots/${shot}`);

  if (flag("--collapse")) {
    const zone = detail.zones.find((z) => detail.nodes.some((n) => n.zone_id === z.id));
    if (!zone) throw new Error("--collapse needs a zone with children");
    const zid = `z-${zone.id}`;
    const kids = new Set(detail.nodes.filter((n) => n.zone_id === zone.id).map((n) => `n-${n.id}`));
    const chipSel = `.react-flow__node-zone[data-id="${zid}"]`;
    await page.getByRole("button", { name: `Collapse zone ${zone.name}` }).click();
    await page.waitForSelector(`${chipSel} .flow-zone--collapsed`, { timeout: 5000 });
    await page.mouse.move(0, 0);
    await page.waitForTimeout(500);

    const state = await page.evaluate(
      ({ chipSel }) => {
        const rect = (el) => {
          const b = el.getBoundingClientRect();
          return { x: b.left, y: b.top, w: b.width, h: b.height };
        };
        const edges = [...document.querySelectorAll(".react-flow__edge")].map((g) => {
          const p = g.querySelector(".react-flow__edge-path");
          const len = p.getTotalLength();
          const m = p.getScreenCTM();
          const pts = [];
          for (let at = 0; at <= len + 4; at += 4) {
            const q = p.getPointAtLength(Math.min(at, len));
            pts.push({ x: m.a * q.x + m.c * q.y + m.e, y: m.b * q.x + m.d * q.y + m.f });
          }
          return { id: g.getAttribute("data-id"), pts };
        });
        return {
          devices: Object.fromEntries(
            [...document.querySelectorAll(".react-flow__node-device")].map((n) => [n.getAttribute("data-id"), rect(n)]),
          ),
          chip: rect(document.querySelector(chipSel)),
          chipText: document.querySelector(chipSel).textContent,
          edges,
        };
      },
      { chipSel },
    );
    const visible = Object.entries(state.devices);
    const expectVisible = detail.nodes.length - kids.size;
    if (visible.length !== expectVisible) add("collapsed device count", String(visible.length), `expected ${expectVisible}`);
    for (const [id] of visible) if (kids.has(id)) add("child still visible", id, zid);
    if (Math.abs(state.chip.w / state.chip.h - 200 / 48) > 0.1) add("chip size", zone.name, `${state.chip.w}x${state.chip.h}`);
    if (!new RegExp(`${kids.size} device`).test(state.chipText)) add("chip count", state.chipText, `expected ${kids.size} devices`);

    // Every drawn edge ends on a visible box: leaves a bottom edge, arrives at a top edge.
    const boxes = [...visible.map(([, r]) => r), state.chip];
    const near = (q, r, top) =>
      q.x >= r.x - 8 && q.x <= r.x + r.w + 8 && Math.abs(q.y - (top ? r.y : r.y + r.h)) <= 8;
    const linkOf = new Map(detail.links.map((l) => [`l-${l.id}`, l]));
    for (const e of state.edges) {
      const start = e.pts[0];
      const end = e.pts[e.pts.length - 1];
      if (!boxes.some((r) => near(start, r, false))) add("edge endpoint on hidden node", e.id, "start");
      if (!boxes.some((r) => near(end, r, true))) add("edge endpoint on hidden node", e.id, "end");
      const l = linkOf.get(e.id);
      const own = new Set(l ? [`n-${l.source_id}`, `n-${l.target_id}`] : []);
      for (const [nid, r] of visible) {
        if (own.has(nid)) continue;
        const inner = { x: r.x + TOL, y: r.y + TOL, w: r.w - 2 * TOL, h: r.h - 2 * TOL };
        if (e.pts.some((q) => q.x > inner.x && q.x < inner.x + inner.w && q.y > inner.y && q.y < inner.y + inner.h))
          add("edge-through-node", e.id, nid);
      }
    }
    await page.addStyleTag({ content: ".react-flow__attribution { display: none !important; }" });
    await page.screenshot({ path: join(outDir, "canvas-zone-collapsed.png") });
    console.log("wrote docs/screenshots/canvas-zone-collapsed.png");

    // Save, reload: still collapsed; the stored box is untouched.
    await page.getByRole("button", { name: "Save layout" }).click();
    await page.waitForFunction(() => document.querySelector(".canvas-bar__state")?.textContent === "Saved", null, { timeout: 5000 });
    const stored = await (await page.request.get(`${BASE}/api/canvases/${detail.id}`)).json();
    const sz = stored.zones.find((z) => z.id === zone.id);
    if (!sz.collapsed) add("collapsed not saved", zone.name, "collapsed false after save");
    // The stored box is never shrunk to the chip.
    if (sz.width < 100 || sz.height < 100) add("zone box shrunk", zone.name, `${sz.width}x${sz.height}`);
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForSelector(`${chipSel} .flow-zone--collapsed`, { timeout: 10_000 });
    await page.getByRole("button", { name: `Expand zone ${zone.name}` }).click();
    await page.waitForTimeout(500);
    const open = await page.evaluate((chipSel) => {
      const b = document.querySelector(chipSel).getBoundingClientRect();
      return { w: b.width, h: b.height };
    }, chipSel);
    if (open.h < state.chip.h * 2) add("expand did not restore", zone.name, `${open.w}x${open.h}`);
    // Put the demo back as it was.
    await page.getByRole("button", { name: "Save layout" }).click();
    await page.waitForFunction(() => document.querySelector(".canvas-bar__state")?.textContent === "Saved", null, { timeout: 5000 });
    const after = await (await page.request.get(`${BASE}/api/canvases/${detail.id}`)).json();
    const az = after.zones.find((z) => z.id === zone.id);
    if (az.collapsed || Math.abs(az.width - sz.width) > 1 || Math.abs(az.height - sz.height) > 1)
      add("expand did not restore", zone.name, `${az.width}x${az.height} collapsed=${az.collapsed}`);
  }

  if (flag("--lod")) {
    const lodNow = () => page.evaluate(() => document.querySelector(".canvas-view")?.getAttribute("data-lod"));
    const order = ["far", "mid", "detail"];
    const zoomTo = async (target) => {
      for (let i = 0; i < 20; i++) {
        const cur = await lodNow();
        if (cur === target) {
          await page.mouse.move(0, 0);
          await page.waitForTimeout(500);
          return true;
        }
        const dir = order.indexOf(target) > order.indexOf(cur) ? "zoomin" : "zoomout";
        await page.locator(`.react-flow__controls-${dir}`).click();
        await page.waitForTimeout(350);
      }
      return false;
    };
    const sizes = {};
    for (const target of ["mid", "far", "detail"]) {
      if (!(await zoomTo(target))) {
        add("lod zoom", target, "not reached in 20 clicks");
        continue;
      }
      const r = await read();
      const d = Object.entries(r.devices);
      const z = Object.entries(r.zones);
      for (let i = 0; i < d.length; i++)
        for (let j = i + 1; j < d.length; j++) if (hit(d[i][1], d[j][1])) add(`${target}: devices overlap`, d[i][0], d[j][0]);
      for (const [id, rc] of d) for (const [zid, zr] of z) if (zid !== zoneOf.get(id) && hit(rc, zr)) add(`${target}: device on another zone`, id, zid);
      const pts = await page.evaluate(() =>
        [...document.querySelectorAll(".react-flow__edge")].map((g) => {
          const p = g.querySelector(".react-flow__edge-path");
          const len = p.getTotalLength();
          const m = p.getScreenCTM();
          const out = [];
          for (let at = 0; at <= len + 4; at += 4) {
            const q = p.getPointAtLength(Math.min(at, len));
            out.push({ x: m.a * q.x + m.c * q.y + m.e, y: m.b * q.x + m.d * q.y + m.f });
          }
          return { id: g.getAttribute("data-id"), pts: out };
        }),
      );
      for (const e of pts) {
        const l = linksById.get(e.id);
        const own = l ? [`n-${l.source_id}`, `n-${l.target_id}`] : [];
        for (const [nid, rc] of d) {
          if (own.includes(nid)) continue;
          const inner = { x: rc.x + TOL, y: rc.y + TOL, w: rc.w - 2 * TOL, h: rc.h - 2 * TOL };
          if (e.pts.some((q) => q.x > inner.x && q.x < inner.x + inner.w && q.y > inner.y && q.y < inner.y + inner.h))
            add(`${target}: edge-through-node`, e.id, nid);
        }
      }
      const handles = await page.evaluate(
        () => [...document.querySelectorAll(".flow-handle")].filter((h) => Number(getComputedStyle(h).opacity) > 0).length,
      );
      if (handles > 0) offenders.push({ rule: `${target}: visible handle`, a: String(handles), b: "at rest" });

      const facts = await page.evaluate(() => {
        const shown = (el) => {
          const cs = getComputedStyle(el);
          const b = el.getBoundingClientRect();
          return cs.visibility === "visible" && Number(cs.opacity) > 0 && b.width > 0;
        };
        return {
          sizes: Object.fromEntries(
            [...document.querySelectorAll(".react-flow__node-device")].map((n) => [n.getAttribute("data-id"), [n.offsetWidth, n.offsetHeight]]),
          ),
          labelsHidden: [...document.querySelectorAll(".faceplate__label")].every((el) => getComputedStyle(el).visibility === "hidden"),
          dots: [...document.querySelectorAll(".faceplate__status")].map(shown),
          hosts: [...document.querySelectorAll(".faceplate__host")].filter(shown).length,
          hostsWhole: [...document.querySelectorAll(".faceplate__host")].filter((el) => shown(el) && el.scrollWidth <= el.clientWidth).length,
          ports: [...document.querySelectorAll(".faceplate__port")].filter(shown).length,
        };
      });
      sizes[target] = facts.sizes;
      if (target === "far") {
        if (!facts.labelsHidden) add("far: label", "faceplate__label", "visibility not hidden");
        if (facts.dots.length === 0 || !facts.dots.every(Boolean)) add("far: status dot", "faceplate__status", "not visible");
      }
      if (target === "detail") {
        if (facts.hosts < 1) add("detail: hostname", "faceplate__host", "none visible");
        else if (facts.hostsWhole < 1) add("detail: hostname", "faceplate__host", "clipped on every card");
        if (facts.ports < 1) add("detail: port", "faceplate__port", "none visible");
      }
      if (target !== "detail" && (facts.hosts > 0 || facts.ports > 0)) add(`${target}: detail text`, "host or port", "visible below detail");
      if (target !== "mid") {
        await page.addStyleTag({ content: ".react-flow__attribution { display: none !important; }" });
        await page.screenshot({ path: join(outDir, `canvas-lod-${target}.png`) });
        console.log(`wrote docs/screenshots/canvas-lod-${target}.png`);
      }
    }
    // Footprint: the same box at every level.
    for (const id of Object.keys(sizes.mid ?? {})) {
      for (const t of ["far", "detail"]) {
        const a = sizes.mid[id];
        const b = sizes[t]?.[id];
        if (!b || Math.abs(a[0] - b[0]) > TOL || Math.abs(a[1] - b[1]) > TOL)
          add("footprint", label.get(id) ?? id, `mid ${a.join("x")} vs ${t} ${b ? b.join("x") : "missing"}`);
      }
    }
  }

  // Light theme result, for a visual check of the type hues on Paper.
  const light = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });
  await light.addInitScript(() => localStorage.setItem("gridhaven.theme", "paper"));
  const lp = await light.newPage();
  await signIn(lp);
  await lp.goto(`${BASE}/canvas/${detail.id}`, { waitUntil: "networkidle" });
  await lp.waitForFunction(
    (n) => document.querySelectorAll(".react-flow__node-device").length === n,
    detail.nodes.length,
    { timeout: 15_000 },
  );
  await lp.waitForTimeout(1500);
  await lp.addStyleTag({ content: ".react-flow__attribution { display: none !important; }" });
  await lp.screenshot({ path: join(outDir, "canvas-nodes-paper.png") });
  console.log("wrote docs/screenshots/canvas-nodes-paper.png");
  await light.close();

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
