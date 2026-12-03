import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import Faceplate from "./Faceplate";

afterEach(cleanup);

describe("Faceplate", () => {
  it("shows label and ip", () => {
    const { container } = render(<Faceplate type="server" label="pve-01" ip="10.0.10.11" hostname="pve" />);
    expect(screen.getByText("pve-01")).toBeTruthy();
    expect(screen.getByText("10.0.10.11").parentElement?.className).toContain("num");
    // The hostname is always in the DOM; CSS shows it at detail zoom only.
    expect(screen.getByText("pve").className).toBe("faceplate__host");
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

describe("Faceplate pill", () => {
  it("takes its outline from the type token via a per-type class", () => {
    const { container, rerender } = render(<Faceplate type="nas" label="a" />);
    expect(container.firstElementChild?.className).toContain("faceplate--type-nas");
    rerender(<Faceplate type="ap" label="a" />);
    expect(container.firstElementChild?.className).toContain("faceplate--type-ap");
  });
  it("sets the name in the semibold class and the ip in mono", () => {
    render(<Faceplate type="vm" label="pve" ip="10.0.0.1" />);
    expect(screen.getByText("pve").className).toBe("faceplate__label");
    expect(screen.getByText("10.0.0.1").className).toContain("num");
  });
  it("shows type in a muted non-mono line without ip or hostname", () => {
    render(<Faceplate type="iot" label="plug" />);
    const sub = screen.getByText("iot");
    expect(sub.className).toContain("faceplate__sub--type");
    expect(sub.className).not.toContain("num");
  });
  it("gives each status a distinct cue", () => {
    const { rerender } = render(<Faceplate type="vm" label="a" status="ok" />);
    expect(screen.getByLabelText("status: ok").className).toContain("status--ok");
    expect(screen.queryByText("DOWN")).toBeNull();
    rerender(<Faceplate type="vm" label="a" status="warn" />);
    expect(screen.getByLabelText("status: warn").className).toContain("status--warn");
    rerender(<Faceplate type="vm" label="a" status="unknown" />);
    expect(screen.getByLabelText("status: unknown").className).toContain("status--unknown");
    rerender(<Faceplate type="vm" label="a" status="down" />);
    expect(screen.getByLabelText("status: down").className).toContain("status--down");
    expect(screen.getByText("DOWN").className).toContain("faceplate__tag");
  });
  it("adds a halo and a text tag for down and degraded only", () => {
    const { container, rerender } = render(<Faceplate type="vm" label="a" ip="10.0.0.1" status="down" />);
    const cls = () => container.firstElementChild?.className ?? "";
    expect(cls()).toContain("faceplate--halo-down");
    expect(screen.getByText("DOWN")).toBeTruthy();
    expect(screen.getByLabelText("status: down")).toBeTruthy();
    rerender(<Faceplate type="vm" label="a" ip="10.0.0.1" status="warn" />);
    expect(cls()).toContain("faceplate--halo-degraded");
    expect(cls()).not.toContain("halo-down");
    expect(screen.getByText("DEGRADED")).toBeTruthy();
    for (const s of ["ok", "unknown"] as const) {
      rerender(<Faceplate type="vm" label="a" ip="10.0.0.1" status={s} />);
      expect(cls()).not.toContain("halo");
      expect(screen.queryByText("DOWN")).toBeNull();
      expect(screen.queryByText("DEGRADED")).toBeNull();
    }
  });
  it("renders 3 chips and +2 for five services", () => {
    const services = ["SSH", "HTTP", "SMB", "DNS", "NFS"].map((name, i) => ({ name, port: 20 + i }));
    const { container } = render(<Faceplate type="nas" label="a" services={services} />);
    const chips = [...container.querySelectorAll(".faceplate__chip")];
    expect(chips).toHaveLength(4);
    expect(chips[3].textContent).toBe("+2");
    expect(chips[0].textContent).toBe("SSH 20");
  });
  it("keeps the name and port in their own spans", () => {
    const { container } = render(<Faceplate type="nas" label="a" services={[{ name: "SSH", port: 22 }]} />);
    expect(container.querySelector(".faceplate__chip-name")?.textContent).toBe("SSH");
    expect(container.querySelector(".faceplate__port")?.textContent).toBe("22");
  });
  it("renders the host span only when both ip and hostname exist", () => {
    const { container, rerender } = render(<Faceplate type="vm" label="a" ip="10.0.0.1" />);
    expect(container.querySelector(".faceplate__host")).toBeNull();
    rerender(<Faceplate type="vm" label="a" hostname="a.lan" />);
    expect(container.querySelector(".faceplate__host")).toBeNull();
    rerender(<Faceplate type="vm" label="a" ip="10.0.0.1" hostname="a.lan" />);
    expect(container.querySelector(".faceplate__host")?.textContent).toBe("a.lan");
  });
  it("renders no chip row without services", () => {
    const { container, rerender } = render(<Faceplate type="nas" label="a" />);
    expect(container.querySelector(".faceplate__chips")).toBeNull();
    rerender(<Faceplate type="nas" label="a" services={[]} />);
    expect(container.querySelector(".faceplate__chips")).toBeNull();
  });
});

describe("Faceplate pulse", () => {
  it("pulses once when turning down, not on first paint", () => {
    const { rerender } = render(<Faceplate type="vm" label="a" status="down" />);
    expect(screen.getByLabelText("status: down").className).not.toContain("pulse");
    rerender(<Faceplate type="vm" label="a" status="ok" />);
    rerender(<Faceplate type="vm" label="a" status="down" />);
    const dot = screen.getByLabelText("status: down");
    expect(dot.className).toContain("faceplate__status--pulse");
    expect(dot.getAttribute("title")).toBe("status: down");
  });
});

describe("Faceplate agent", () => {
  it("uses the cloud glyph, the agent class and an agent sub line", () => {
    const { container } = render(<Faceplate type="server" label="edge" agent />);
    expect(container.firstElementChild?.className).toContain("faceplate--agent");
    expect(container.querySelector(".faceplate__tile path")?.getAttribute("d")).toContain("a3.5 3.5");
    expect(screen.getByText("agent").className).toContain("faceplate__sub--type");
  });
  it("keeps the ip when there is one and the server glyph otherwise", () => {
    const { container, rerender } = render(<Faceplate type="server" label="edge" ip="203.0.113.5" agent />);
    expect(screen.getByText("203.0.113.5")).toBeTruthy();
    rerender(<Faceplate type="server" label="edge" />);
    expect(container.firstElementChild?.className).not.toContain("faceplate--agent");
    expect(container.querySelector(".faceplate__tile path")?.getAttribute("d") ?? "").not.toContain("a3.5 3.5");
  });
});
