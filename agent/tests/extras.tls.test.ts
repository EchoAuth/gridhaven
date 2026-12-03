import fs from "node:fs";
import type { AddressInfo } from "node:net";
import path from "node:path";
import tls from "node:tls";
import { describe, expect, it, vi } from "vitest";
import { certInfo, checkCert, createTlsCollector } from "../src/extras/tls.js";

const fx = (n: string): Buffer => fs.readFileSync(path.join(__dirname, "fixtures", n));

describe("tls", () => {
  it("certInfo computes days and names", () => {
    const now = Date.parse("2030-01-01T00:00:00Z");
    const info = certInfo(
      { valid_to: "Jan 11 12:00:00 2030 GMT", issuer: { CN: "CA" }, subject: { CN: "example.test" } },
      now,
    );
    expect(info).toEqual({
      expires_at: "2030-01-11T12:00:00.000Z", days_left: 10, issuer: "CA", subject: "example.test",
    });
    expect(() => certInfo({}, now)).toThrow();
  });

  it("reads the cert of a local server", async () => {
    const server = tls.createServer({ key: fx("tls_key.pem"), cert: fx("tls_cert.pem") }, (s) => s.end());
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    try {
      const port = (server.address() as AddressInfo).port;
      const c = await checkCert({ host: "127.0.0.1", port });
      expect(c.error).toBeUndefined();
      expect(c.days_left).not.toBeNull();
      expect(c.days_left as number).toBeGreaterThan(3000);
      expect(c.subject).toBe("localhost");
      expect(c.issuer).toBe("localhost");
    } finally {
      await new Promise((r) => server.close(r));
    }
  });

  it("returns an error entry for an unreachable port", async () => {
    const server = tls.createServer({ key: fx("tls_key.pem"), cert: fx("tls_cert.pem") });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as AddressInfo).port;
    await new Promise((r) => server.close(r));
    const c = await checkCert({ host: "127.0.0.1", port });
    expect(c).toMatchObject({ expires_at: null, days_left: null, issuer: "", subject: "" });
    expect(c.error?.length).toBeGreaterThan(0);
    expect(c.error?.length).toBeLessThanOrEqual(200);
  });

  it("caches between reports for an hour", async () => {
    const check = vi.fn(async (t: { host: string; port: number }) => ({
      ...t, expires_at: null, days_left: null, issuer: "", subject: "",
    }));
    let t = 0;
    const run = createTlsCollector([{ host: "a", port: 443 }], () => t, 3_600_000, check);
    await run();
    t = 3_599_000;
    await run();
    expect(check).toHaveBeenCalledTimes(1);
    t = 3_700_000;
    await run();
    expect(check).toHaveBeenCalledTimes(2);
  });
});
