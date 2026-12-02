// Derives the sidebar pages and theme ids from the app source, so the screenshot run never drifts.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const src = join(dirname(fileURLToPath(import.meta.url)), "..", "src");

export function readNavPages() {
  const text = readFileSync(join(src, "app", "nav.ts"), "utf8");
  const pages = [...text.matchAll(/\{\s*to:\s*"([^"]+)"\s*,\s*label:\s*"([^"]+)"/g)].map((m) => ({
    to: m[1],
    label: m[2],
    slug: m[1].replace(/^\//, ""),
  }));
  if (pages.length < 20) throw new Error(`readNavPages: only ${pages.length} pages found in nav.ts`);
  return pages;
}

export function readThemeIds() {
  const text = readFileSync(join(src, "themes", "index.ts"), "utf8");
  const files = new Map(
    [...text.matchAll(/import\s*\{\s*(\w+)\s*\}\s*from\s*"\.\/([\w-]+)"/g)].map((m) => [m[1], m[2]]),
  );
  const list = /THEMES:\s*Theme\[\]\s*=\s*\[([^\]]*)\]/.exec(text);
  if (!list) throw new Error("readThemeIds: THEMES array not found");
  const ids = list[1]
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((name) => {
      const file = files.get(name);
      if (!file) throw new Error(`readThemeIds: no import for ${name}`);
      const m = /\bid:\s*"([^"]+)"/.exec(readFileSync(join(src, "themes", `${file}.ts`), "utf8"));
      if (!m) throw new Error(`readThemeIds: no id in ${file}.ts`);
      return m[1];
    });
  if (ids.length !== 7) throw new Error(`readThemeIds: expected 7 themes, found ${ids.length}`);
  return ids;
}
