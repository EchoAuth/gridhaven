// Bundle budget: fails when the eager JS or any single chunk grows past its limit.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const MAX_INITIAL_KB = 300;
const MAX_CHUNK_KB = 500;

const dist = join(dirname(fileURLToPath(import.meta.url)), "..", "dist");
const html = readFileSync(join(dist, "index.html"), "utf8");
const kb = (n) => (n / 1024).toFixed(1).padStart(8);

const initial = new Set();
for (const tag of html.match(/<(script|link)\b[^>]*>/g) ?? []) {
  const isEntry = /^<script\b/.test(tag) && /type="module"/.test(tag);
  const isPreload = /rel="modulepreload"/.test(tag);
  if (!isEntry && !isPreload) continue;
  const m = tag.match(/(?:src|href)="([^"]+)"/);
  if (m) initial.add(m[1].replace(/^\//, ""));
}

const info = (file) => {
  const buf = readFileSync(join(dist, file));
  return { file, raw: buf.length, gz: gzipSync(buf).length };
};

const chunks = readdirSync(join(dist, "assets"))
  .filter((f) => f.endsWith(".js") && statSync(join(dist, "assets", f)).isFile())
  .map((f) => info(`assets/${f}`));
const eager = [...initial].filter((f) => f.endsWith(".js")).map(info);

console.log("JS chunks (raw KB / gzip KB)");
for (const c of chunks.sort((a, b) => b.raw - a.raw)) {
  console.log(`${kb(c.raw)} ${kb(c.gz)}  ${initial.has(c.file) ? "eager " : "lazy  "}${c.file}`);
}
const total = eager.reduce((n, c) => n + c.raw, 0);
const totalGz = eager.reduce((n, c) => n + c.gz, 0);
console.log(`\nInitial JS: ${kb(total)} KB raw, ${kb(totalGz)} KB gzip (limit ${MAX_INITIAL_KB} KB raw)`);

const errors = [];
if (total > MAX_INITIAL_KB * 1024) errors.push(`initial JS ${(total / 1024).toFixed(1)} KB exceeds ${MAX_INITIAL_KB} KB`);
for (const c of chunks) {
  if (c.raw > MAX_CHUNK_KB * 1024) errors.push(`${c.file} is ${(c.raw / 1024).toFixed(1)} KB, over ${MAX_CHUNK_KB} KB`);
}
if (errors.length) {
  console.error(`\nBundle budget failed:\n- ${errors.join("\n- ")}`);
  process.exit(1);
}
console.log("Bundle budget ok");
