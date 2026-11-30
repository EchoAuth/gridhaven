import { describe, expect, it } from "vitest";
import { slugify, wikiToMarkdown } from "./slug";

describe("slugify", () => {
  it("matches the backend", () => {
    expect(slugify("Core Switch 01")).toBe("core-switch-01");
    expect(slugify("  --Café / NAS!  ")).toBe("cafe-nas");
    expect(slugify("???")).toBe("");
  });
});

describe("wikiToMarkdown", () => {
  it("links outside code only", () => {
    expect(wikiToMarkdown("see [[NAS|box]] `[[x]]`")).toBe("see [box](/docs/nas) `[[x]]`");
  });
  it("uses the target as label and skips fences", () => {
    expect(wikiToMarkdown("[[Core Switch 01]]\n```\n[[a]]\n```\n[[b]]")).toBe(
      "[Core Switch 01](/docs/core-switch-01)\n```\n[[a]]\n```\n[b](/docs/b)",
    );
  });
});
