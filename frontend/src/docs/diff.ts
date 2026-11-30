export interface DiffLine {
  kind: "same" | "add" | "del";
  text: string;
  aLine?: number;
  bLine?: number;
}

function lines(s: string): string[] {
  if (s === "") return [];
  const out = s.split("\n");
  if (out[out.length - 1] === "") out.pop();
  return out;
}

/** Line diff via LCS. `a` is the old text, `b` the new. A single trailing newline is not a line. */
export function lineDiff(a: string, b: string): DiffLine[] {
  const x = lines(a);
  const y = lines(b);
  const n = x.length;
  const m = y.length;
  const w = m + 1;
  const t = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      t[i * w + j] =
        x[i] === y[j]
          ? t[(i + 1) * w + j + 1] + 1
          : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && x[i] === y[j]) {
      out.push({ kind: "same", text: x[i], aLine: i + 1, bLine: j + 1 });
      i++;
      j++;
    } else if (j >= m || (i < n && t[(i + 1) * w + j] >= t[i * w + j + 1])) {
      out.push({ kind: "del", text: x[i], aLine: i + 1 });
      i++;
    } else {
      out.push({ kind: "add", text: y[j], bLine: j + 1 });
      j++;
    }
  }
  return out;
}
