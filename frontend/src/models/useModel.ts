import { useCallback, useEffect, useState } from "react";
import { api } from "../api/client";
import type { DeviceModel } from "../api/types";

const cache = new Map<string, DeviceModel>();

export const clearModelCache = (slug?: string) => (slug ? cache.delete(slug) : cache.clear());

export type ModelState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; model: DeviceModel };

/** Fetches a catalog model once per slug; later opens read the in-memory copy. */
export function useModel(slug: string | null | undefined): { state: ModelState | null; retry: () => void } {
  const [tries, setTries] = useState(0);
  const [result, setResult] = useState<{ slug: string; tries: number; state: ModelState } | null>(null);

  useEffect(() => {
    if (!slug || cache.has(slug)) return;
    let live = true;
    api.models
      .get(slug)
      .then((model) => {
        cache.set(slug, model);
        if (live) setResult({ slug, tries, state: { status: "ready", model } });
      })
      .catch((e: unknown) => {
        if (live)
          setResult({
            slug,
            tries,
            state: { status: "error", message: e instanceof Error ? e.message : "Request failed" },
          });
      });
    return () => {
      live = false;
    };
  }, [slug, tries]);

  const retry = useCallback(() => {
    setResult(null);
    setTries((t) => t + 1);
  }, []);

  if (!slug) return { state: null, retry };
  const hit = cache.get(slug);
  if (hit) return { state: { status: "ready", model: hit }, retry };
  if (result && result.slug === slug && result.tries === tries) return { state: result.state, retry };
  return { state: { status: "loading" }, retry };
}
