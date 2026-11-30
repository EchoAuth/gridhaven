import { describe, expect, it } from "vitest";
import { ApiError } from "../api/client";
import {
  fieldErrors,
  validateLink,
  validateNode,
  type LinkDraft,
  type NodeDraft,
} from "./validate";

const node = (o: Partial<NodeDraft> = {}): NodeDraft => ({
  type: "server",
  label: "nas",
  hostname: "",
  ip: "",
  mac: "",
  notes: "",
  ...o,
});
const link = (o: Partial<LinkDraft> = {}): LinkDraft => ({
  kind: "ethernet",
  label: "",
  vlan_id: "",
  speed_mbps: "",
  ...o,
});

describe("validateNode", () => {
  it("accepts a minimal device", () => {
    expect(validateNode(node())).toEqual({});
  });
  it("requires a label and caps its length", () => {
    expect(validateNode(node({ label: "  " })).label).toBeTruthy();
    expect(validateNode(node({ label: "x".repeat(121) })).label).toBeTruthy();
  });
  it("caps hostname at 255", () => {
    expect(validateNode(node({ hostname: "h".repeat(256) })).hostname).toBeTruthy();
  });
  it("checks IPs", () => {
    expect(validateNode(node({ ip: "999.1.1.1" })).ip).toBeTruthy();
    expect(validateNode(node({ ip: "10.0.0.12" })).ip).toBeUndefined();
    expect(validateNode(node({ ip: "fe80::1" })).ip).toBeUndefined();
    expect(validateNode(node({ ip: "::1" })).ip).toBeUndefined();
    expect(validateNode(node({ ip: "1:2:3:4:5:6:7:8" })).ip).toBeUndefined();
    expect(validateNode(node({ ip: "1:2:3" })).ip).toBeTruthy();
    expect(validateNode(node({ ip: "1::2::3" })).ip).toBeTruthy();
    expect(validateNode(node({ ip: "10.0.0" })).ip).toBeTruthy();
  });
  it("checks MACs", () => {
    expect(validateNode(node({ mac: "aa:bb:cc:dd:ee:ff" })).mac).toBeUndefined();
    expect(validateNode(node({ mac: "aabb" })).mac).toBeTruthy();
  });
});

describe("validateLink", () => {
  it("accepts empty optional fields", () => {
    expect(validateLink(link())).toEqual({});
  });
  it("bounds the VLAN ID", () => {
    expect(validateLink(link({ vlan_id: "0" })).vlan_id).toBeTruthy();
    expect(validateLink(link({ vlan_id: "4095" })).vlan_id).toBeTruthy();
    expect(validateLink(link({ vlan_id: "4094" })).vlan_id).toBeUndefined();
    expect(validateLink(link({ vlan_id: "1" })).vlan_id).toBeUndefined();
  });
  it("needs a positive integer speed", () => {
    expect(validateLink(link({ speed_mbps: "0" })).speed_mbps).toBeTruthy();
    expect(validateLink(link({ speed_mbps: "1.5" })).speed_mbps).toBeTruthy();
    expect(validateLink(link({ speed_mbps: "2500" })).speed_mbps).toBeUndefined();
  });
});

describe("fieldErrors", () => {
  const FIELDS = ["label", "ip"] as const;
  it("maps 422 locs to fields and the rest to a form error", () => {
    const err = new ApiError(422, "x", [
      { loc: ["body", "ip"], msg: "invalid IP address" },
      { loc: ["body"], msg: "bad body" },
    ]);
    expect(fieldErrors(err, FIELDS)).toEqual({
      fields: { ip: "invalid IP address" },
      form: "bad body",
    });
  });
  it("uses the message for other errors", () => {
    expect(fieldErrors(new ApiError(500, "Boom", undefined), FIELDS)).toEqual({
      fields: {},
      form: "Boom",
    });
  });
});
