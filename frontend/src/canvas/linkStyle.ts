import { useSyncExternalStore } from "react";
import type { LinkStyle } from "../api/types";

export const LINK_STYLE_CHOICES: LinkStyle[] = ["curved", "orthogonal"];

const KEY = "gridhaven.linkStyle";
const EVENT = "gridhaven:link-style";

export function isLinkStyle(v: unknown): v is LinkStyle {
  return typeof v === "string" && (LINK_STYLE_CHOICES as string[]).includes(v);
}

/** Stored choice; anything unknown or unreadable falls back to "curved". */
export function getLinkStyle(): LinkStyle {
  try {
    const v = localStorage.getItem(KEY);
    if (isLinkStyle(v)) return v;
  } catch {
    /* storage unavailable */
  }
  return "curved";
}

type StyleSyncer = (s: LinkStyle) => unknown;
let syncer: StyleSyncer | null = null;

/** The app registers the server writer here so this module stays free of api calls. */
export function registerLinkStyleSync(fn: StyleSyncer | null): void {
  syncer = fn;
}

/** Stores and applies a choice; returns the syncer's promise so a caller can report a failed save. */
export function setLinkStyle(
  next: LinkStyle,
  { sync = true }: { sync?: boolean } = {},
): Promise<unknown> | undefined {
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* storage unavailable */
  }
  window.dispatchEvent(new Event(EVENT));
  if (sync && syncer) {
    try {
      const r = syncer(next);
      if (r && typeof (r as Promise<unknown>).then === "function") {
        const pr = r as Promise<unknown>;
        pr.catch(() => {});
        return pr;
      }
    } catch (e) {
      return Promise.reject(e);
    }
  }
  return undefined;
}

/** Applies the server's stored choice when it is valid and differs from the local one. */
export async function syncLinkStyleFromServer(
  fetcher: () => Promise<{ link_style?: string }>,
): Promise<void> {
  try {
    const { link_style } = await fetcher();
    if (isLinkStyle(link_style) && link_style !== getLinkStyle()) {
      setLinkStyle(link_style, { sync: false });
    }
  } catch {
    /* keep the local choice */
  }
}

function subscribe(cb: () => void): () => void {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
}

export function useLinkStyle(): LinkStyle {
  return useSyncExternalStore(subscribe, getLinkStyle, () => "curved" as LinkStyle);
}
