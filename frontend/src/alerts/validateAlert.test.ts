import { describe, expect, it } from "vitest";
import { validateAlert, type AlertDraft } from "./validateAlert";

const ok: AlertDraft = { enabled: true, threshold: "3", cooldown_min: "15", quiet_start: "", quiet_end: "" };

describe("validateAlert", () => {
  it("accepts a valid draft", () => {
    expect(validateAlert(ok)).toEqual({});
    expect(validateAlert({ ...ok, threshold: "20", cooldown_min: "1440", quiet_start: "22:00", quiet_end: "06:30" })).toEqual({});
    expect(validateAlert({ ...ok, cooldown_min: "0" })).toEqual({});
  });
  it("limits threshold to 1-20", () => {
    for (const v of ["0", "21", "", "2.5", "x"]) expect(validateAlert({ ...ok, threshold: v }).threshold).toBeTruthy();
  });
  it("limits cooldown to 0-1440 minutes", () => {
    for (const v of ["-1", "1441", "", "abc"]) expect(validateAlert({ ...ok, cooldown_min: v }).cooldown).toBeTruthy();
  });
  it("needs both quiet times or neither", () => {
    expect(validateAlert({ ...ok, quiet_start: "22:00" }).quiet).toBeTruthy();
    expect(validateAlert({ ...ok, quiet_end: "06:00" }).quiet).toBeTruthy();
    expect(validateAlert({ ...ok, quiet_start: "25:00", quiet_end: "06:00" }).quiet).toBeTruthy();
  });
});
