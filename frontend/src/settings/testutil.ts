import { vi } from "vitest";

export type Handler = (method: string, url: string, body?: unknown) => { status?: number; body?: unknown };

/** Stubs fetch with a routing function; returns the mock for call assertions. */
export function stubFetch(handler: Handler) {
  const mock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(init.body as string) : undefined;
    const r = handler(method, url, body);
    const status = r.status ?? 200;
    return Promise.resolve({
      ok: status < 400,
      status,
      statusText: "",
      json: () => Promise.resolve(r.body),
    });
  });
  vi.stubGlobal("fetch", mock);
  return mock;
}
