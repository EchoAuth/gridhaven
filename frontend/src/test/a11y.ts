import axe from "axe-core";
import { expect } from "vitest";

const RULES = [
  "button-name",
  "label",
  "link-name",
  "image-alt",
  "aria-allowed-attr",
  "aria-allowed-role",
  "aria-command-name",
  "aria-dialog-name",
  "aria-hidden-body",
  "aria-hidden-focus",
  "aria-input-field-name",
  "aria-required-attr",
  "aria-required-children",
  "aria-required-parent",
  "aria-roles",
  "aria-valid-attr",
  "aria-valid-attr-value",
  "heading-order",
  "landmark-one-main",
  "duplicate-id",
  "duplicate-id-aria",
];

/** Runs axe-core on a rendered container; color-contrast is left out because jsdom cannot compute it. */
export async function expectNoA11yViolations(container: Element = document.body) {
  const result = await axe.run(container, {
    runOnly: { type: "rule", values: RULES },
    rules: { "color-contrast": { enabled: false } },
  });
  const report = result.violations.map(
    (v) => `${v.id}: ${v.help}\n${v.nodes.map((n) => `  ${n.target.join(" ")} :: ${n.html.slice(0, 140)}`).join("\n")}`,
  );
  expect(report, report.join("\n")).toEqual([]);
}
