import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import FrontPanel from "./FrontPanel";
import { eight, odd48, poe24, udm } from "./panelLayout.fixtures";

afterEach(cleanup);

describe("FrontPanel", () => {
  it("renders exactly one group per port", () => {
    for (const m of [eight, poe24, odd48, udm]) {
      const { container, unmount } = render(<FrontPanel model={m} />);
      expect(container.querySelectorAll("g.fp-port")).toHaveLength(m.ports.length);
      unmount();
    }
  });

  it("draws one PoE glyph per PoE port in the panel", () => {
    const { container } = render(<FrontPanel model={poe24} compact />);
    expect(container.querySelectorAll("svg.front-panel__svg .fp-poe")).toHaveLength(24);
    cleanup();
    const none = render(<FrontPanel model={eight} compact />);
    expect(none.container.querySelectorAll(".fp-poe")).toHaveLength(0);
  });

  it("gives every state a distinct class and cue", () => {
    const { container } = render(
      <FrontPanel model={eight} states={{ "1": "known", "2": "unidentified" }} compact />,
    );
    const g = (n: string) => container.querySelector(`g[data-port="${n}"]`)!;
    expect(g("1").getAttribute("class")).toContain("fp-port--known");
    expect(g("2").getAttribute("class")).toContain("fp-port--unidentified");
    expect(g("3").getAttribute("class")).toContain("fp-port--nolink");
    expect(g("2").querySelector("[stroke-dasharray]")).not.toBeNull();
    expect(g("1").querySelector("[stroke-dasharray]")).toBeNull();
    expect(g("3").querySelector("[stroke-dasharray]")).toBeNull();
    expect(g("1").querySelector("title")!.textContent).toBe("Port 1 - RJ45 1G - known device");
    expect(g("3").querySelector("title")!.textContent).toBe("Port 3 - RJ45 1G - no link");
  });

  it("titles a PoE port and summarises the panel", () => {
    const { container } = render(<FrontPanel model={poe24} />);
    expect(container.querySelector('g[data-port="5"] title')!.textContent).toBe(
      "Port 5 - RJ45 1G - PoE - no link",
    );
    expect(container.querySelector("svg.front-panel__svg")!.getAttribute("aria-label")).toBe(
      "24 x RJ45 1G, 2 x SFP+ 10G, PoE on 24",
    );
  });

  it("shows the legend unless compact, and reports clicks", () => {
    const onPortClick = vi.fn();
    const { container, queryByLabelText, rerender } = render(
      <FrontPanel model={eight} onPortClick={onPortClick} />,
    );
    expect(queryByLabelText("Legend")).not.toBeNull();
    fireEvent.click(container.querySelector('g[data-port="4"]')!);
    expect(onPortClick).toHaveBeenCalledWith("4", "lan:4");
    rerender(<FrontPanel model={eight} compact />);
    expect(queryByLabelText("Legend")).toBeNull();
  });

  it("colours by group:number key, ahead of label-keyed states", () => {
    const { container } = render(
      <FrontPanel
        model={udm}
        states={{ "9": "unidentified" }}
        stateByKey={{ "wan:9": "known" }}
        selectedKey="wan:9"
        onPortClick={() => {}}
      />,
    );
    const wan = container.querySelector('g[data-key="wan:9"]')!;
    expect(wan.getAttribute("data-state")).toBe("known");
    expect(wan.getAttribute("class")).toContain("fp-port--selected");
    expect(wan.getAttribute("aria-pressed")).toBe("true");
    const other = container.querySelector('g[data-key="sfp-lan:9"]')!;
    expect(other.getAttribute("data-state")).toBe("unidentified");
    expect(other.getAttribute("aria-pressed")).toBe("false");
  });

  it("passes the group-qualified key on click", () => {
    const onPortClick = vi.fn();
    const { container } = render(
      <FrontPanel model={udm} stateByKey={{ "wan:9": "known" }} onPortClick={onPortClick} />,
    );
    fireEvent.click(container.querySelector('g[data-key="wan:9"]')!);
    expect(onPortClick).toHaveBeenCalledWith("9", "wan:9");
  });

  it("tags every port with data-port-key and marks cabled ones", () => {
    const { container } = render(<FrontPanel model={eight} compact busyKeys={new Set(["lan:2"])} />);
    expect(container.querySelectorAll("g.fp-port[data-port-key]")).toHaveLength(8);
    const g = (k: string) => container.querySelector(`[data-port-key="${k}"]`)!;
    expect(g("lan:3").getAttribute("class")).not.toContain("fp-port--cabled");
    expect(g("lan:2").getAttribute("class")).toContain("fp-port--cabled");
  });

  it("reports pointer down and up with the port key", () => {
    const down = vi.fn();
    const up = vi.fn();
    const { container } = render(<FrontPanel model={eight} compact onPortPointerDown={down} onPortPointerUp={up} />);
    const g = container.querySelector('[data-port-key="lan:4"]')!;
    expect(g.getAttribute("class")).toContain("fp-port--drag");
    fireEvent.pointerDown(g);
    fireEvent.pointerUp(g);
    expect(down).toHaveBeenCalledWith("lan:4", expect.anything());
    expect(up).toHaveBeenCalledWith("lan:4", expect.anything());
  });
});
