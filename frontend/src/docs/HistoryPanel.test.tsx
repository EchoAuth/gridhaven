import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import HistoryPanel from "./HistoryPanel";
import { ApiError, api } from "../api/client";
import type { PageRead, RevisionRead, RevisionSummary } from "../api/types";

const page: PageRead = {
  id: 7,
  slug: "nas",
  title: "NAS",
  node_id: null,
  rev: 3,
  updated_at: "2026-01-01T00:00:00Z",
  created_at: "2026-01-01T00:00:00Z",
  body_md: "alpha\nbeta\ngamma",
  links: [],
  backlinks: [],
};

const list: RevisionSummary[] = [
  { rev: 3, title: "NAS", created_at: "2026-01-03T00:00:00Z", size: 16 },
  { rev: 2, title: "NAS", created_at: "2026-01-02T00:00:00Z", size: 12 },
  { rev: 1, title: "Old NAS", created_at: "2026-01-01T00:00:00Z", size: 10 },
];
const rev1: RevisionRead = {
  rev: 1,
  title: "Old NAS",
  body_md: "alpha\nbeta two\n",
  created_at: "2026-01-01T00:00:00Z",
};

function mock(l = list) {
  vi.spyOn(api.pages, "revisions").mockResolvedValue(l);
  return vi.spyOn(api.pages, "revision").mockResolvedValue(rev1);
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("HistoryPanel", () => {
  it("lists revisions and shows a +/- diff for the selected one", async () => {
    mock();
    render(<HistoryPanel page={page} dirty={false} onRestored={vi.fn()} />);
    await screen.findByRole("listbox", { name: "Revisions" });
    expect(screen.getByText("current")).toBeTruthy();
    expect(screen.getByText("16 bytes")).toBeTruthy();
    fireEvent.click(screen.getByRole("option", { name: /rev 1/ }));
    await waitFor(() => expect(document.querySelector('[data-kind="del"]')).toBeTruthy());
    const del = document.querySelector('[data-kind="del"]')!;
    const add = [...document.querySelectorAll('[data-kind="add"]')];
    expect(del.textContent).toContain("-");
    expect(del.textContent).toContain("beta two");
    expect(add.length).toBe(2);
    expect(add[0].textContent).toContain("+");
    expect(document.querySelector(".docs-diff__title del")?.textContent).toBe("Old NAS");
  });

  it("disables Restore for the current rev", async () => {
    mock();
    render(<HistoryPanel page={page} dirty={false} onRestored={vi.fn()} />);
    const opt = await screen.findByRole("option", { name: /current/ });
    fireEvent.click(opt);
    const btn = screen.getByRole("button", { name: "Restore rev 3" }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
  });

  it("restores with the page rev as base and reports the result", async () => {
    mock();
    const next = { ...page, rev: 4 };
    const restore = vi.spyOn(api.pages, "restore").mockResolvedValue(next);
    const onRestored = vi.fn();
    render(<HistoryPanel page={page} dirty={false} onRestored={onRestored} />);
    fireEvent.click(await screen.findByRole("option", { name: /rev 1/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Restore rev 1" }));
    await waitFor(() => expect(onRestored).toHaveBeenCalledWith(next));
    expect(restore).toHaveBeenCalledWith(7, 1, 3);
  });

  it("does not restore when a dirty editor declines the confirm", async () => {
    mock();
    const restore = vi.spyOn(api.pages, "restore");
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<HistoryPanel page={page} dirty onRestored={vi.fn()} />);
    fireEvent.click(await screen.findByRole("option", { name: /rev 1/ }));
    fireEvent.click(screen.getByRole("button", { name: "Restore rev 1" }));
    expect(confirm).toHaveBeenCalledWith("Discard unsaved changes and restore rev 1?");
    expect(restore).not.toHaveBeenCalled();
  });

  it("moves selection with the arrow keys", async () => {
    const rev = mock();
    render(<HistoryPanel page={page} dirty={false} onRestored={vi.fn()} />);
    const box = await screen.findByRole("listbox");
    await waitFor(() => expect(rev).toHaveBeenCalledWith(7, 2));
    fireEvent.keyDown(box, { key: "ArrowDown" });
    await waitFor(() => expect(rev).toHaveBeenCalledWith(7, 1));
    expect(screen.getByRole("option", { name: /rev 1/ }).getAttribute("aria-selected")).toBe("true");
  });

  it("shows the empty state for a page with one revision", async () => {
    mock([list[0]]);
    render(<HistoryPanel page={page} dirty={false} onRestored={vi.fn()} />);
    expect(await screen.findByText("No earlier revisions. Each save adds one.")).toBeTruthy();
    expect(screen.getAllByRole("option").length).toBe(1);
  });

  it("shows skeleton rows while loading", () => {
    vi.spyOn(api.pages, "revisions").mockReturnValue(new Promise(() => {}));
    render(<HistoryPanel page={page} dirty={false} onRestored={vi.fn()} />);
    expect(screen.getByLabelText("Loading revisions")).toBeTruthy();
  });

  it("shows an inline error for the list and retries", async () => {
    const spy = vi
      .spyOn(api.pages, "revisions")
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValue(list);
    vi.spyOn(api.pages, "revision").mockResolvedValue(rev1);
    render(<HistoryPanel page={page} dirty={false} onRestored={vi.fn()} />);
    expect((await screen.findByRole("alert")).textContent).toContain("boom");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByRole("listbox");
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("shows a diff error independently of the list", async () => {
    vi.spyOn(api.pages, "revisions").mockResolvedValue(list);
    vi.spyOn(api.pages, "revision").mockRejectedValue(new Error("no rev"));
    render(<HistoryPanel page={page} dirty={false} onRestored={vi.fn()} />);
    expect((await screen.findByRole("alert")).textContent).toContain("no rev");
    expect(screen.getByRole("listbox")).toBeTruthy();
  });

  it("passes a 409 to onConflict", async () => {
    mock();
    vi.spyOn(api.pages, "restore").mockRejectedValue(new ApiError(409, "c", "c", { current_rev: 9 }));
    const onConflict = vi.fn();
    render(<HistoryPanel page={page} dirty={false} onRestored={vi.fn()} onConflict={onConflict} />);
    fireEvent.click(await screen.findByRole("button", { name: "Restore rev 2" }));
    await waitFor(() => expect(onConflict).toHaveBeenCalledWith(9));
  });
});
