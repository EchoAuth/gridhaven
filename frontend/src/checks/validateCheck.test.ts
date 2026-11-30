import { describe, expect, it } from "vitest";
import { validateCheck, type CheckDraft } from "./validateCheck";

const base: CheckDraft = {
  kind: "icmp",
  target: "10.0.0.1",
  port: "",
  expect_status: "",
  keyword: "",
  interval_s: "60",
  timeout_s: "5",
};
const v = (o: Partial<CheckDraft>) => validateCheck({ ...base, ...o });

describe("validateCheck", () => {
  it("accepts valid icmp, tcp and http", () => {
    expect(v({})).toEqual({});
    expect(v({ kind: "tcp", port: "22" })).toEqual({});
    expect(
      v({
        kind: "http",
        target: "https://a.lan",
        expect_status: "200",
        keyword: "ok",
      }),
    ).toEqual({});
  });
  it("rejects timeout >= interval", () => {
    expect(v({ timeout_s: "60" }).timeout_s).toBeTruthy();
    expect(v({ timeout_s: "59" }).timeout_s).toBeUndefined();
  });
  it("requires a port for tcp", () => {
    expect(v({ kind: "tcp" }).port).toBeTruthy();
    expect(v({ kind: "tcp", port: "70000" }).port).toBeTruthy();
  });
  it("rejects a port on icmp", () => {
    expect(v({ port: "80" }).port).toBeTruthy();
  });
  it("requires a scheme on http targets", () => {
    expect(v({ kind: "http", target: "a.lan" }).target).toBeTruthy();
  });
  it("rejects keyword and status on tcp", () => {
    const e = v({
      kind: "tcp",
      port: "22",
      keyword: "x",
      expect_status: "200",
    });
    expect(e.keyword).toBeTruthy();
    expect(e.expect_status).toBeTruthy();
  });
  it("bounds interval and expected status", () => {
    expect(v({ interval_s: "5" }).interval_s).toBeTruthy();
    expect(
      v({ kind: "http", target: "http://x", expect_status: "99" })
        .expect_status,
    ).toBeTruthy();
  });
});
