import { describe, expect, it } from "vitest";
import { ApiError } from "../api/client";
import { mediaErrorMessage } from "./mediaErrors";

describe("mediaErrorMessage", () => {
  it("maps the upload statuses", () => {
    expect(mediaErrorMessage(new ApiError(413, "x", "x"))).toBe("File is larger than the server limit");
    expect(mediaErrorMessage(new ApiError(415, "x", "x"))).toBe("Only PNG, JPEG, WebP or PDF files");
    expect(mediaErrorMessage(new ApiError(422, "x", "x"))).toBe("File is empty");
  });

  it("falls back to the server detail", () => {
    expect(mediaErrorMessage(new ApiError(404, "Not found", "Device not found"))).toBe("Device not found");
    expect(mediaErrorMessage(new ApiError(500, "Server error", null))).toBe("Server error");
  });

  it("handles plain errors", () => {
    expect(mediaErrorMessage(new Error("offline"))).toBe("offline");
    expect(mediaErrorMessage("nope")).toBe("Request failed");
  });
});
