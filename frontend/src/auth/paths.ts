/** Only same-origin paths are followed after login; anything else falls back to the canvas list. */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/canvas";
  if (/^\/(login|setup)(\/|\?|$)/.test(next)) return "/canvas";
  return next;
}

export function loginUrl(from: string): string {
  return `/login?next=${encodeURIComponent(from)}`;
}
