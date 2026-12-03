import { describe, expect, it, vi } from "vitest";
import { Client, HttpError } from "../src/client.js";
import { VERSION } from "../src/version.js";

const resp = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("Client", () => {
  it("sends bearer, json, user agent to the right path", async () => {
    const f = vi.fn(async () => resp(202, { next_in_s: 30 }));
    const c = new Client("http://h", f as unknown as typeof fetch);
    const r = await c.report("gha_t", { agent_uid: "u" } as never);
    expect(r.next_in_s).toBe(30);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://h/api/agent/report");
    const h = init.headers as Record<string, string>;
    expect(h["Authorization"]).toBe("Bearer gha_t");
    expect(h["Content-Type"]).toBe("application/json");
    expect(h["User-Agent"]).toBe(`gridhaven-agent/${VERSION}`);
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({ agent_uid: "u" });
  });

  it("uses enroll paths", async () => {
    const f = vi.fn(async () => resp(201, { node_id: 1 }));
    const c = new Client("http://h", f as unknown as typeof fetch);
    await c.enroll("t", {} as never);
    await c.enrollKey("k", {} as never);
    expect(f.mock.calls.map((x) => (x as unknown as [string])[0])).toEqual([
      "http://h/api/agent/enroll",
      "http://h/api/agent/enroll-key",
    ]);
  });

  it("maps non-2xx to HttpError", async () => {
    const f = async () => resp(409, { detail: "not enrolled" });
    const c = new Client("http://h", f as unknown as typeof fetch);
    const err = await c.report("t", {} as never).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HttpError);
    expect((err as HttpError).status).toBe(409);
    expect((err as HttpError).detail).toBe("not enrolled");
  });
});
