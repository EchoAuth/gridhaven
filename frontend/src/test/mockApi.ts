import { vi } from "vitest";

export interface MockReply {
  status?: number;
  body?: unknown;
}

export type Handler = (url: string, init: RequestInit) => MockReply | undefined;

export interface Call {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

/** Stubs fetch with a handler; unhandled URLs answer 200 with []. Returns the recorded calls. */
export function mockApi(handler: Handler): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation((url: string, init: RequestInit = {}) => {
      calls.push({
        method: init.method ?? "GET",
        url,
        headers: (init.headers ?? {}) as Record<string, string>,
        body: init.body ? JSON.parse(init.body as string) : undefined,
      });
      const r = handler(url, init) ?? {};
      const status = r.status ?? 200;
      return Promise.resolve({
        ok: status < 400,
        status,
        statusText: "",
        json: () => Promise.resolve(r.body === undefined ? [] : r.body),
      });
    }),
  );
  return calls;
}

export const status = (o: Partial<Record<string, unknown>> = {}) => ({
  setup_required: false,
  authenticated: true,
  username: "admin",
  share: false,
  ...o,
});
