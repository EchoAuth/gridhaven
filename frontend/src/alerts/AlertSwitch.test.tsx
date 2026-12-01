import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import AlertSwitch from "./AlertSwitch";

afterEach(cleanup);

describe("AlertSwitch", () => {
  it("exposes state, a text cue and calls onChange with the next value", () => {
    const onChange = vi.fn();
    render(<AlertSwitch checked={false} onChange={onChange} label="Alerts for nas" />);
    const sw = screen.getByRole("switch", { name: "Alerts for nas" });
    expect(sw.getAttribute("aria-checked")).toBe("false");
    expect(sw.textContent).toBe("Off");
    fireEvent.click(sw);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it("shows On when checked and supports the small size", () => {
    render(<AlertSwitch checked onChange={() => {}} label="x" size="small" />);
    const sw = screen.getByRole("switch");
    expect(sw.textContent).toBe("On");
    expect(sw.className).toContain("al-switch--small");
  });

  it("is busy and disabled while saving", () => {
    const onChange = vi.fn();
    render(<AlertSwitch checked={false} onChange={onChange} label="x" busy />);
    const sw = screen.getByRole("switch") as HTMLButtonElement;
    expect(sw.getAttribute("aria-busy")).toBe("true");
    expect(sw.disabled).toBe(true);
    fireEvent.click(sw);
    expect(onChange).not.toHaveBeenCalled();
  });
});
