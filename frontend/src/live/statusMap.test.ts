import { describe, expect, it } from "vitest";
import { toFaceplateStatus } from "./statusMap";

describe("toFaceplateStatus", () => {
  it("maps every state", () => {
    expect(toFaceplateStatus("up")).toBe("ok");
    expect(toFaceplateStatus("down")).toBe("down");
    expect(toFaceplateStatus("unknown")).toBe("unknown");
    expect(toFaceplateStatus(undefined)).toBeUndefined();
  });
});
