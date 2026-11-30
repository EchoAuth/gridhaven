const isBoundary = (text: string, i: number) => i === 0 || /[\s\-_/.:]/.test(text[i - 1]);

/** Case-insensitive subsequence score; contiguous and word-start matches score higher. null = no match. */
export function fuzzyScore(query: string, text: string): number | null {
  const q = query.trim().toLowerCase();
  if (!q) return 0;
  const t = text.toLowerCase();
  const at = t.indexOf(q);
  if (at >= 0) {
    return 1000 + (isBoundary(t, at) ? 200 : 0) - at - t.length * 0.1;
  }
  let score = 0;
  let ti = 0;
  let prev = -2;
  for (const ch of q) {
    const found = t.indexOf(ch, ti);
    if (found < 0) return null;
    score += 10;
    if (found === prev + 1) score += 15;
    if (isBoundary(t, found)) score += 10;
    score -= Math.min(found - ti, 5);
    prev = found;
    ti = found + 1;
  }
  return Math.min(score, 900);
}

export function rank<T>(query: string, items: T[], text: (t: T) => string): T[] {
  if (!query.trim()) return items;
  const scored: { item: T; score: number; i: number }[] = [];
  items.forEach((item, i) => {
    const score = fuzzyScore(query, text(item));
    if (score !== null) scored.push({ item, score, i });
  });
  scored.sort((a, b) => b.score - a.score || a.i - b.i);
  return scored.map((s) => s.item);
}
