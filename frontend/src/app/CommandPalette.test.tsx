import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CommandsProvider, useRegisterCommands } from "./commands";

afterEach(cleanup);

function Harness({ a, b }: { a: () => void; b: () => void }) {
  useRegisterCommands(
    [
      { id: "a", label: "Add device", group: "Canvas", hint: "N", run: a },
      { id: "b", label: "Toggle theme", group: "App", run: b },
      { id: "c", label: "Navigate to Docs", group: "Navigate", run: () => {} },
    ],
    [a, b],
  );
  return <button>opener</button>;
}

function setup() {
  const a = vi.fn();
  const b = vi.fn();
  render(
    <CommandsProvider>
      <Harness a={a} b={b} />
    </CommandsProvider>,
  );
  return { a, b };
}

const openIt = () => fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });

describe("CommandPalette", () => {
  it("opens on Ctrl+K with the dialog and combobox roles", () => {
    setup();
    expect(screen.queryByRole("dialog")).toBeNull();
    openIt();
    const dialog = screen.getByRole("dialog", { name: "Command palette" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    const input = screen.getByRole("combobox");
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute("aria-controls")).toBe(screen.getByRole("listbox").id);
    expect(screen.getAllByRole("option")).toHaveLength(3);
    expect(screen.getByText("Canvas")).toBeTruthy();
  });

  it("filters by query", () => {
    setup();
    openIt();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "theme" } });
    const opts = screen.getAllByRole("option");
    expect(opts).toHaveLength(1);
    expect(opts[0].textContent).toContain("Toggle theme");
  });

  it("moves with arrows (wrapping) and runs on Enter, then closes", () => {
    const { a, b } = setup();
    openIt();
    const input = screen.getByRole("combobox");
    // order: Navigate, Canvas, App
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(screen.getAllByRole("option")[1].getAttribute("aria-selected")).toBe("true");
    expect(input.getAttribute("aria-activedescendant")).toBe(screen.getAllByRole("option")[1].id);
    fireEvent.keyDown(input, { key: "ArrowUp" });
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(screen.getAllByRole("option")[2].getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(b).toHaveBeenCalledTimes(1);
    expect(a).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closes on Escape and restores focus", () => {
    setup();
    const opener = screen.getByRole("button", { name: "opener" });
    opener.focus();
    openIt();
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("closes on a backdrop click and toggles with Ctrl+K", () => {
    setup();
    openIt();
    const dialog = screen.getByRole("dialog");
    fireEvent.mouseDown(dialog.parentElement as HTMLElement);
    expect(screen.queryByRole("dialog")).toBeNull();
    openIt();
    openIt();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows only the empty line when nothing matches", () => {
    setup();
    openIt();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "zzzq" } });
    expect(screen.getByText(/No commands match/).textContent).toBe("No commands match “zzzq”");
    expect(screen.queryAllByRole("option")).toHaveLength(0);
  });

  it("lists docs commands under their own group", () => {
    function DocsHarness() {
      useRegisterCommands(
        [
          { id: "d1", label: "Search docs", group: "Docs", run: () => {} },
          { id: "d2", label: "New docs page", group: "Docs", run: () => {} },
        ],
        [],
      );
      return null;
    }
    render(
      <CommandsProvider>
        <DocsHarness />
      </CommandsProvider>,
    );
    openIt();
    const group = screen.getByRole("group", { name: "Docs" });
    expect(group.textContent).toContain("Search docs");
    expect(group.textContent).toContain("New docs page");
  });
});
