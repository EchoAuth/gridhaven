import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import type { CheckResult } from "../api/types";
import Sparkline from "./Sparkline";

afterEach(cleanup);

const mk = (id: number, state: CheckResult["state"]): CheckResult => ({
  id,
  check_id: 1,
  at: "2026-01-01T00:00:00Z",
  state,
  latency_ms: state === "up" ? id * 3 : null,
  detail: "",
});

it("renders one bar per result with counts in the label", () => {
  const rows = [mk(1, "up"), mk(2, "up"), mk(3, "down"), mk(4, "unknown")];
  const { container } = render(<Sparkline results={rows} />);
  expect(container.querySelectorAll("rect")).toHaveLength(4);
  expect(screen.getByRole("img").getAttribute("aria-label")).toBe(
    "Last 4 results: 2 up, 1 down",
  );
});

it("handles no results", () => {
  const { container } = render(<Sparkline results={[]} />);
  expect(container.querySelectorAll("rect")).toHaveLength(0);
});
