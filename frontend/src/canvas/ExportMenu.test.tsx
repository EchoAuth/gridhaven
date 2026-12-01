import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setTheme } from "../theme";
import ExportMenu, { type ExportMenuHandle } from "./ExportMenu";

afterEach(cleanup);

function setup(over: Partial<React.ComponentProps<typeof ExportMenu>> = {}) {
  const props = {
    empty: false,
    busy: false,
    dirty: false,
    onImage: vi.fn(),
    onExportLayout: vi.fn(),
    onImportFile: vi.fn(),
    ...over,
  };
  render(<ExportMenu {...props} />);
  return props;
}
const button = () => screen.getByRole("button", { name: /^Export(ing)?$/ });

describe("ExportMenu", () => {
  it("exposes menu semantics", () => {
    setup();
    expect(button().getAttribute("aria-haspopup")).toBe("menu");
    expect(button().getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(button());
    expect(button().getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("menu")).toBeTruthy();
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual([
      "Download PNG",
      "Download SVG",
      "Download layout JSON",
      "Import layout JSON...",
    ]);
    expect(screen.getByRole("separator")).toBeTruthy();
  });

  it("focuses the first item and moves with arrow keys, wrapping", () => {
    setup();
    fireEvent.click(button());
    const items = screen.getAllByRole("menuitem");
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(items[0], { key: "ArrowDown" });
    expect(document.activeElement).toBe(items[1]);
    fireEvent.keyDown(items[1], { key: "End" });
    expect(document.activeElement).toBe(items[3]);
    fireEvent.keyDown(items[3], { key: "ArrowDown" });
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(items[0], { key: "ArrowUp" });
    expect(document.activeElement).toBe(items[3]);
  });

  it("activates an item and closes", () => {
    const p = setup();
    fireEvent.click(button());
    fireEvent.click(screen.getByRole("menuitem", { name: "Download SVG" }));
    expect(p.onImage).toHaveBeenCalledWith("svg", expect.anything(), expect.anything());
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("Escape closes and returns focus to the button", () => {
    setup();
    fireEvent.click(button());
    fireEvent.keyDown(screen.getAllByRole("menuitem")[1], { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(button());
  });

  it("closes on an outside click", () => {
    setup();
    fireEvent.click(button());
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("disables image rows on an empty canvas and skips them", () => {
    setup({ empty: true });
    fireEvent.click(button());
    const png = screen.getByRole("menuitem", { name: "Download PNG" }) as HTMLButtonElement;
    expect(png.disabled).toBe(true);
    expect(png.title).toBe("Nothing to export yet");
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Download layout JSON" }));
  });

  it("notes that only the saved layout is exported when dirty", () => {
    setup({ dirty: true });
    fireEvent.click(button());
    expect(screen.getByText("saved layout only")).toBeTruthy();
  });

  it("shows Exporting and disables the button while busy", () => {
    setup({ busy: true });
    expect((button() as HTMLButtonElement).disabled).toBe(true);
    expect(button().textContent).toContain("Exporting");
  });

  it("passes the chosen file on and can open the picker by handle", () => {
    const ref = createRef<ExportMenuHandle>();
    const onImportFile = vi.fn();
    const { container } = render(
      <ExportMenu
        ref={ref}
        empty={false}
        busy={false}
        dirty={false}
        onImage={vi.fn()}
        onExportLayout={vi.fn()}
        onImportFile={onImportFile}
      />,
    );
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    const click = vi.spyOn(input, "click");
    ref.current?.openImport();
    expect(click).toHaveBeenCalled();
    const f = new File(["{}"], "a.json", { type: "application/json" });
    fireEvent.change(input, { target: { files: [f] } });
    expect(onImportFile).toHaveBeenCalledWith(f);
  });

  it("uses the theme chosen since the last export, without a reload", () => {
    const p = setup();
    setTheme("ink", { sync: false });
    fireEvent.click(button());
    fireEvent.click(screen.getByRole("menuitem", { name: "Download PNG" }));
    expect(vi.mocked(p.onImage).mock.calls[0][1].id).toBe("ink");
    setTheme("blueprint", { sync: false });
    fireEvent.click(button());
    fireEvent.click(screen.getByRole("menuitem", { name: "Download PNG" }));
    expect(vi.mocked(p.onImage).mock.calls[1][1].id).toBe("blueprint");
  });
});
