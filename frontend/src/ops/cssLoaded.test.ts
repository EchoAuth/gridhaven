import { describe, expect, it } from "vitest";
import backups from "../pages/Backups.tsx?raw";
import power from "../pages/Power.tsx?raw";
import updates from "../pages/Updates.tsx?raw";

describe("ops pages load the table scroll styles", () => {
  const pages = { Backups: backups, Power: power, Updates: updates };
  for (const [name, src] of Object.entries(pages)) {
    it(`${name} imports domains.css`, () => {
      expect(src).toContain('import "../domains/domains.css"');
    });
  }
});
