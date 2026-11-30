/** Mirrors backend `docs/links.py` slugify. */
export function slugify(text: string): string {
  const folded = text.normalize("NFKD").replace(/[\u0080-￿]/g, "");
  const slug = folded
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug.slice(0, 120).replace(/^-+|-+$/g, "");
}

const FENCE_RE = /(^|\n)[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(\n[ \t]*\2[`~]*[ \t]*(?=\n|$)|$)/g;
const INLINE_RE = /(`+)(?:(?!\1)[\s\S])+?\1/g;
const WIKI_RE = /\[\[([^[\]\n]+?)\]\]/g;
const PLACEHOLDER = (i: number) => `\u0000code${i}\u0000`;

/** Rewrites `[[Target]]` / `[[Target|Label]]` to markdown links, leaving code untouched. */
export function wikiToMarkdown(md: string): string {
  const stash: string[] = [];
  const keep = (m: string) => {
    stash.push(m);
    return PLACEHOLDER(stash.length - 1);
  };
  let text = md.replace(FENCE_RE, keep).replace(INLINE_RE, keep);
  text = text.replace(WIKI_RE, (whole, inner: string) => {
    const [target, ...rest] = inner.split("|");
    const slug = slugify(target);
    if (!slug) return whole;
    const label = (rest.length ? rest.join("|") : target).trim() || target.trim();
    return `[${label.replace(/[[\]]/g, "\\$&")}](/docs/${slug})`;
  });
  // eslint-disable-next-line no-control-regex
  return text.replace(/\u0000code(\d+)\u0000/g, (_, i: string) => stash[Number(i)]);
}
