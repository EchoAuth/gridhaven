import { describe, expect, it } from "vitest";
import {
  absoluteTime,
  ageLabel,
  backupStateLabel,
  backupStateTone,
  backupStatusLabel,
  bytesLabel,
  fromLocalInput,
  hoursSince,
  observedLabel,
  parseNumber,
  pctLabel,
  runtimeLabel,
  sourceLabel,
  toLocalInput,
  updateStateLabel,
  updateStateTone,
  upsStateLabel,
  upsStateTone,
} from "./opsFormat";

describe("ageLabel", () => {
  it("covers every branch", () => {
    expect(ageLabel(null)).toBe("Never run");
    expect(ageLabel(0)).toBe("Under 1 hour ago");
    expect(ageLabel(0.9)).toBe("Under 1 hour ago");
    expect(ageLabel(1)).toBe("1 hour ago");
    expect(ageLabel(5.7)).toBe("5 hours ago");
    expect(ageLabel(23.9)).toBe("23 hours ago");
    expect(ageLabel(24)).toBe("1 day ago");
    expect(ageLabel(80)).toBe("3 days ago");
  });
});

describe("bytesLabel", () => {
  it("covers every branch", () => {
    expect(bytesLabel(null)).toBe("-");
    expect(bytesLabel(-1)).toBe("-");
    expect(bytesLabel(0)).toBe("0 B");
    expect(bytesLabel(512)).toBe("512 B");
    expect(bytesLabel(1024)).toBe("1 KiB");
    expect(bytesLabel(1536)).toBe("1.5 KiB");
    expect(bytesLabel(5 * 1024 ** 2)).toBe("5 MiB");
    expect(bytesLabel(1.5 * 1024 ** 3)).toBe("1.5 GiB");
    expect(bytesLabel(2 * 1024 ** 4)).toBe("2 TiB");
    expect(bytesLabel(3000 * 1024 ** 4)).toBe("3000 TiB");
  });
});

describe("runtimeLabel", () => {
  it("covers every branch", () => {
    expect(runtimeLabel(null)).toBe("-");
    expect(runtimeLabel(-5)).toBe("-");
    expect(runtimeLabel(0)).toBe("0 s");
    expect(runtimeLabel(45)).toBe("45 s");
    expect(runtimeLabel(1800)).toBe("30 min");
    expect(runtimeLabel(3900)).toBe("1 h 5 min");
    expect(runtimeLabel(7200)).toBe("2 h");
  });
});

describe("pctLabel", () => {
  it("covers every branch", () => {
    expect(pctLabel(null)).toBe("-");
    expect(pctLabel(34)).toBe("34 %");
    expect(pctLabel(33.6)).toBe("34 %");
    expect(pctLabel(0)).toBe("0 %");
  });
});

describe("state labels and tones", () => {
  it("backup", () => {
    expect([backupStateLabel("ok"), backupStateTone("ok")]).toEqual(["OK", "ok"]);
    expect([backupStateLabel("warn"), backupStateTone("warn")]).toEqual(["Overdue", "warning"]);
    expect([backupStateLabel("failed"), backupStateTone("failed")]).toEqual(["Failed", "down"]);
    expect([backupStateLabel("unknown"), backupStateTone("unknown")]).toEqual(["Unknown", "muted"]);
  });
  it("ups", () => {
    expect([upsStateLabel("ok"), upsStateTone("ok")]).toEqual(["OK", "ok"]);
    expect([upsStateLabel("warn"), upsStateTone("warn")]).toEqual(["Warning", "warning"]);
    expect([upsStateLabel("on_battery"), upsStateTone("on_battery")]).toEqual(["On battery", "critical"]);
    expect([upsStateLabel("unknown"), upsStateTone("unknown")]).toEqual(["Unknown", "muted"]);
  });
  it("update", () => {
    expect([updateStateLabel("security"), updateStateTone("security")]).toEqual(["Security", "critical"]);
    expect([updateStateLabel("pending"), updateStateTone("pending")]).toEqual(["Pending", "warning"]);
    expect([updateStateLabel("ok"), updateStateTone("ok")]).toEqual(["OK", "ok"]);
  });
});

describe("time helpers", () => {
  const now = Date.parse("2026-01-02T12:00:00Z");
  it("hoursSince", () => {
    expect(hoursSince(null, now)).toBeNull();
    expect(hoursSince("garbage", now)).toBeNull();
    expect(hoursSince("2026-01-02T07:00:00Z", now)).toBe(5);
    expect(hoursSince("2026-01-03T07:00:00Z", now)).toBe(0);
  });
  it("observedLabel", () => {
    expect(observedLabel(null, now)).toBe("Never");
    expect(observedLabel("2026-01-02T07:00:00Z", now)).toBe("5 hours ago");
  });
  it("absoluteTime", () => {
    expect(absoluteTime(null)).toBeUndefined();
    expect(absoluteTime("garbage")).toBeUndefined();
    expect(absoluteTime("2026-01-02T07:00:00Z")).toBeTruthy();
  });
  it("datetime-local round trip", () => {
    expect(toLocalInput(null)).toBe("");
    expect(toLocalInput("garbage")).toBe("");
    const iso = "2026-01-02T07:30:00.000Z";
    expect(fromLocalInput(toLocalInput(iso))).toBe(iso);
    expect(fromLocalInput("")).toBeNull();
    expect(fromLocalInput("nope")).toBeNull();
  });
});

describe("misc", () => {
  it("parseNumber", () => {
    expect(parseNumber(" ")).toBeNull();
    expect(parseNumber("12")).toBe(12);
    expect(parseNumber("abc")).toBe("invalid");
  });
  it("labels", () => {
    expect(sourceLabel("manual")).toBe("Manual");
    expect(sourceLabel("apcupsd")).toBe("apcupsd");
    expect(backupStatusLabel("success")).toBe("Success");
  });
});
