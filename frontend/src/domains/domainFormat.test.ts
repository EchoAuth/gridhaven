import { describe, expect, it } from "vitest";
import {
  exposureEndpoint,
  exposureTarget,
  expiryLabel,
  expiryTone,
  flagLabel,
  looksLikeIpv4,
} from "./domainFormat";

describe("expiryLabel", () => {
  it("covers every branch", () => {
    expect(expiryLabel({ days_left: -3, expiry_state: "expired" })).toBe("Expired 3 days ago");
    expect(expiryLabel({ days_left: -1, expiry_state: "expired" })).toBe("Expired 1 day ago");
    expect(expiryLabel({ days_left: 0, expiry_state: "critical" })).toBe("Expires today");
    expect(expiryLabel({ days_left: 12, expiry_state: "warning" })).toBe("12 days left");
    expect(expiryLabel({ days_left: 1, expiry_state: "critical" })).toBe("1 day left");
    expect(expiryLabel({ days_left: null, expiry_state: "unknown" })).toBe("No expiry date");
  });
});

describe("expiryTone", () => {
  it("maps states to status tokens", () => {
    expect(expiryTone("ok")).toBe("ok");
    expect(expiryTone("warning")).toBe("warn");
    expect(expiryTone("critical")).toBe("danger");
    expect(expiryTone("expired")).toBe("down");
    expect(expiryTone("unknown")).toBe("muted");
  });
});

describe("flagLabel", () => {
  it("labels every flag", () => {
    expect(flagLabel("unintended")).toBe("Not intended");
    expect(flagLabel("no_target")).toBe("No target device");
    expect(flagLabel("admin_port")).toBe("Admin port");
    expect(flagLabel("unknown_domain")).toBe("Hostname under no known domain");
  });
});

describe("exposureTarget", () => {
  it("formats device and port", () => {
    expect(exposureTarget({ node_label: "nas", internal_port: 8080 })).toBe("nas:8080");
    expect(exposureTarget({ node_label: "nas", internal_port: null })).toBe("nas");
    expect(exposureTarget({ node_label: null, internal_port: 80 })).toBe("No device");
  });
});

describe("exposureEndpoint", () => {
  it("formats per kind", () => {
    expect(
      exposureEndpoint({ kind: "tunnel", hostname: "a.example.net", external_port: null, protocol: "https" }),
    ).toBe("a.example.net");
    expect(
      exposureEndpoint({ kind: "port_forward", hostname: "", external_port: 2222, protocol: "tcp" }),
    ).toBe(":2222/tcp");
    expect(
      exposureEndpoint({ kind: "port_forward", hostname: "home.example.net", external_port: 443, protocol: "tcp" }),
    ).toBe("home.example.net:443/tcp");
  });
});

describe("looksLikeIpv4", () => {
  it("checks dotted quads", () => {
    expect(looksLikeIpv4("10.0.0.5")).toBe(true);
    expect(looksLikeIpv4("10.0.0.300")).toBe(false);
    expect(looksLikeIpv4("nas")).toBe(false);
  });
});
