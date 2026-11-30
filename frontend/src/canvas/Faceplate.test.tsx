import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import Faceplate from "./Faceplate";

afterEach(cleanup);

describe("Faceplate", () => {
  it("shows label and ip", () => {
    const { container } = render(<Faceplate type="server" label="pve-01" ip="10.0.10.11" hostname="pve" />);
    expect(screen.getByText("pve-01")).toBeTruthy();
    expect(screen.getByText("10.0.10.11").className).toContain("num");
    expect(screen.queryByText("pve")).toBeNull();
    expect(container.firstElementChild?.getAttribute("data-type")).toBe("server");
  });
  it("falls back to hostname then type", () => {
    const { rerender } = render(<Faceplate type="nas" label="tank" hostname="tank.lan" />);
    expect(screen.getByText("tank.lan")).toBeTruthy();
    rerender(<Faceplate type="nas" label="tank" />);
    expect(screen.getByText("nas")).toBeTruthy();
  });
  it("renders status dot only when given", () => {
    const { rerender } = render(<Faceplate type="vm" label="a" status="warn" />);
    expect(screen.getByLabelText("status: warn")).toBeTruthy();
    rerender(<Faceplate type="vm" label="a" />);
    expect(screen.queryByLabelText(/^status:/)).toBeNull();
  });
  it("marks selected", () => {
    const { container } = render(<Faceplate type="vm" label="a" selected />);
    expect(container.firstElementChild?.className).toContain("faceplate--selected");
  });
  it("puts the full label in title", () => {
    const long = "x".repeat(60);
    render(<Faceplate type="vm" label={long} />);
    expect(screen.getByTitle(long)).toBeTruthy();
  });
});
