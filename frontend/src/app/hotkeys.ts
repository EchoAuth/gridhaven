import { useEffect, useRef } from "react";

export function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.tagName === "INPUT" || el.tagName === "SELECT" || el.tagName === "TEXTAREA") return true;
  return el.isContentEditable || el.contentEditable === "true";
}

/**
 * Matches keys against sequences such as "n" or "g c". `feed` returns the matched
 * sequence, or null. A second key must arrive within `timeoutMs` of the first.
 */
export function createSequenceMatcher(sequences: string[], timeoutMs = 1000) {
  const parsed = sequences.map((s) => ({ raw: s, keys: s.split(" ").filter(Boolean) }));
  let pending: string[] = [];
  let last = 0;

  function match(keys: string[]): { hit: string | null; prefix: boolean } {
    const hit = parsed.find((p) => p.keys.length === keys.length && p.keys.every((k, i) => k === keys[i]));
    const prefix = parsed.some(
      (p) => p.keys.length > keys.length && keys.every((k, i) => k === p.keys[i]),
    );
    return { hit: hit?.raw ?? null, prefix };
  }

  return function feed(key: string, now: number): string | null {
    if (pending.length > 0 && now - last > timeoutMs) pending = [];
    let keys = [...pending, key];
    let res = match(keys);
    if (!res.hit && !res.prefix && pending.length > 0) {
      keys = [key];
      res = match(keys);
    }
    if (res.hit) {
      pending = [];
      return res.hit;
    }
    if (res.prefix) {
      pending = keys;
      last = now;
    } else {
      pending = [];
    }
    return null;
  };
}

/** One document keydown listener; bindings map a sequence ("n", "g c", "/") to a handler. */
export function useHotkeys(bindings: Record<string, () => void>) {
  const ref = useRef(bindings);
  useEffect(() => {
    ref.current = bindings;
  });
  const sig = Object.keys(bindings).join("|");
  useEffect(() => {
    const feed = createSequenceMatcher(sig ? sig.split("|") : []);
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.defaultPrevented) return;
      if (isTypingTarget(e.target)) return;
      if (e.key.length > 1) return;
      const hit = feed(e.key, Date.now());
      if (hit && ref.current[hit]) {
        e.preventDefault();
        ref.current[hit]();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [sig]);
}
