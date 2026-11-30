import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import NodeDocsButton from "./NodeDocsButton";
import { ApiError, api } from "../api/client";
import type { PageRead } from "../api/types";

const page = (slug: string): PageRead => ({
  id: 1, slug, title: "Pve 01", node_id: 5, rev: 1, updated_at: "", created_at: "",
  body_md: "", links: [], backlinks: [],
});

function mount() {
  const router = createMemoryRouter(
    [
      { path: "/", element: <NodeDocsButton nodeId={5} nodeName="Pve 01" /> },
      { path: "/docs/:slug", element: <p>docs page</p> },
    ],
    { initialEntries: ["/"] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("NodeDocsButton", () => {
  it("opens an existing page", async () => {
    vi.spyOn(api.pages, "forNode").mockResolvedValue(page("pve-01"));
    const router = mount();
    expect((screen.getByRole("button", { name: "Docs" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(await screen.findByRole("button", { name: "Open docs" }));
    expect(router.state.location.pathname).toBe("/docs/pve-01");
  });

  it("creates a page linked to the node when missing", async () => {
    vi.spyOn(api.pages, "forNode").mockRejectedValue(new ApiError(404, "nope", "nope"));
    const create = vi.spyOn(api.pages, "create").mockResolvedValue(page("pve-01"));
    const router = mount();
    fireEvent.click(await screen.findByRole("button", { name: "Create docs page" }));
    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/docs/pve-01"));
    expect(create).toHaveBeenCalledWith({ title: "Pve 01", node_id: 5, body_md: "" });
  });

  it("retries once with a suffixed slug on a slug conflict", async () => {
    vi.spyOn(api.pages, "forNode").mockRejectedValue(new ApiError(404, "nope", "nope"));
    const create = vi
      .spyOn(api.pages, "create")
      .mockRejectedValueOnce(new ApiError(409, "slug 'pve-01' is taken", "slug 'pve-01' is taken"))
      .mockResolvedValueOnce(page("pve-01-5"));
    const router = mount();
    fireEvent.click(await screen.findByRole("button", { name: "Create docs page" }));
    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/docs/pve-01-5"));
    expect(create).toHaveBeenLastCalledWith({
      title: "Pve 01", node_id: 5, body_md: "", slug: "pve-01-5",
    });
  });

  it("shows an inline error with retry", async () => {
    const f = vi.spyOn(api.pages, "forNode").mockRejectedValue(new Error("down"));
    mount();
    expect((await screen.findByRole("alert")).textContent).toContain("down");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await vi.waitFor(() => expect(f).toHaveBeenCalledTimes(2));
  });
});
