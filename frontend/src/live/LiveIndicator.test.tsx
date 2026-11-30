import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import LiveIndicator from "./LiveIndicator";

afterEach(cleanup);

describe("LiveIndicator", () => {
  it.each([
    ["live", "Live"],
    ["connecting", "Connecting"],
    ["reconnecting", "Reconnecting"],
  ] as const)("renders %s", (connection, text) => {
    render(<LiveIndicator connection={connection} />);
    expect(screen.getByRole("status").textContent).toBe(text);
  });
});
