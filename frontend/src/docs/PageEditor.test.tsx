import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import PageEditor from "./PageEditor";
import { ApiError, api } from "../api/client";
import type { PageRead } from "../api/types";

const page: PageRead = {
  id: 7,
  slug: "nas",
  title: "NAS",
  node_id: null,
  rev: 3,
  updated_at: "2026-01-01T00:00:00Z",
  created_at: "2026-01-01T00:00:00Z",
  body_md: "hello",
  links: [],
  backlinks: [],
};

function setup() {
  const props = {
    page,
    onSaved: vi.fn(),
    onDeleted: vi.fn(),
    onDirtyChange: vi.fn(),
    onReload: vi.fn(),
    onMissing: vi.fn(),
  };
  render(
    <MemoryRouter>
      <PageEditor {...props} />
    </MemoryRouter>,
  );
  return props;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("PageEditor", () => {
  it("is clean until edited, then saves with base_rev", async () => {
    const update = vi.spyOn(api.pages, "update").mockResolvedValue({ ...page, rev: 4, body_md: "hello!" });
    const props = setup();
    const save = screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Markdown body"), { target: { value: "hello!" } });
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith(7, { title: "NAS", body_md: "hello!", base_rev: 3 }),
    );
    await waitFor(() => expect(screen.getByText("Saved")).toBeTruthy());
    expect(props.onSaved).toHaveBeenCalled();
  });

  it("saves on Ctrl+S", async () => {
    const update = vi.spyOn(api.pages, "update").mockResolvedValue(page);
    setup();
    fireEvent.change(screen.getByLabelText("Page title"), { target: { value: "NAS 2" } });
    fireEvent.keyDown(document, { key: "s", ctrlKey: true });
    await waitFor(() => expect(update).toHaveBeenCalled());
  });

  it("shows a conflict alert and keeps the text", async () => {
    vi.spyOn(api.pages, "update").mockRejectedValue(
      new ApiError(409, "conflict", "conflict", { detail: "conflict", current_rev: 5 }),
    );
    const props = setup();
    fireEvent.change(screen.getByLabelText("Markdown body"), { target: { value: "mine" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("This page changed elsewhere (now rev 5)");
    expect((screen.getByLabelText("Markdown body") as HTMLTextAreaElement).value).toBe("mine");
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(props.onReload).toHaveBeenCalled();
  });
});

describe("PageEditor history", () => {
  it("opens History from the tablist and shows the conflict notice on a 409 restore", async () => {
    vi.spyOn(api.pages, "revisions").mockResolvedValue([
      { rev: 3, title: "NAS", created_at: "2026-01-03T00:00:00Z", size: 5 },
      { rev: 2, title: "NAS", created_at: "2026-01-02T00:00:00Z", size: 4 },
    ]);
    vi.spyOn(api.pages, "revision").mockResolvedValue({
      rev: 2,
      title: "NAS",
      body_md: "old",
      created_at: "2026-01-02T00:00:00Z",
    });
    vi.spyOn(api.pages, "restore").mockRejectedValue(
      new ApiError(409, "conflict", "conflict", { detail: "conflict", current_rev: 6 }),
    );
    setup();
    fireEvent.click(screen.getByRole("tab", { name: "History" }));
    expect(screen.getByRole("tab", { name: "History" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.click(await screen.findByRole("button", { name: "Restore rev 2" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("This page changed elsewhere (now rev 6)");
  });

  it("replaces the editor state after a restore", async () => {
    vi.spyOn(api.pages, "revisions").mockResolvedValue([
      { rev: 3, title: "NAS", created_at: "2026-01-03T00:00:00Z", size: 5 },
      { rev: 2, title: "Old", created_at: "2026-01-02T00:00:00Z", size: 3 },
    ]);
    vi.spyOn(api.pages, "revision").mockResolvedValue({
      rev: 2,
      title: "Old",
      body_md: "old",
      created_at: "2026-01-02T00:00:00Z",
    });
    vi.spyOn(api.pages, "restore").mockResolvedValue({ ...page, rev: 4, title: "Old", body_md: "old" });
    const props = setup();
    fireEvent.click(screen.getByRole("tab", { name: "History" }));
    fireEvent.click(await screen.findByRole("button", { name: "Restore rev 2" }));
    expect(await screen.findByText("Restored rev 2 as rev 4")).toBeTruthy();
    expect(props.onSaved).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("tab", { name: "Edit" }));
    expect((screen.getByLabelText("Page title") as HTMLInputElement).value).toBe("Old");
    expect((screen.getByLabelText("Markdown body") as HTMLTextAreaElement).value).toBe("old");
  });
});
