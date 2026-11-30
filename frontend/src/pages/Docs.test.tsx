import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryRouter, RouterProvider } from "react-router";
import Docs from "./Docs";
import { ApiError, api } from "../api/client";
import type { PageRead } from "../api/types";

const made: PageRead = {
  id: 1,
  slug: "core-switch",
  title: "Core Switch",
  node_id: null,
  rev: 1,
  updated_at: "2026-01-01T00:00:00Z",
  created_at: "2026-01-01T00:00:00Z",
  body_md: "",
  links: [],
  backlinks: [],
};

function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      { path: "/docs", element: <Docs /> },
      { path: "/docs/:slug", element: <Docs /> },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Docs", () => {
  it("renders the empty list state", async () => {
    vi.spyOn(api.pages, "list").mockResolvedValue([]);
    renderAt("/docs");
    expect(await screen.findByText(/No pages yet/)).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "New page" }).length).toBeGreaterThan(0);
  });

  it("creating a page navigates to its slug", async () => {
    vi.spyOn(api.pages, "list").mockResolvedValue([]);
    vi.spyOn(api.pages, "getBySlug").mockResolvedValue(made);
    const create = vi.spyOn(api.pages, "create").mockResolvedValue(made);
    const router = renderAt("/docs");
    await screen.findByText(/No pages yet/);
    fireEvent.click(screen.getAllByRole("button", { name: "New page" })[0]);
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Core Switch" } });
    fireEvent.click(screen.getByRole("button", { name: "Create page" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/docs/core-switch"));
    expect(create).toHaveBeenCalledWith({ title: "Core Switch" });
  });

  it("shows Create it for a missing slug", async () => {
    vi.spyOn(api.pages, "list").mockResolvedValue([]);
    vi.spyOn(api.pages, "getBySlug").mockRejectedValue(new ApiError(404, "Not Found", "Not Found"));
    renderAt("/docs/ghost");
    expect(await screen.findByText("No page called ghost")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Create it" })).toBeTruthy();
  });

  it("opens with full-text results from ?q=", async () => {
    vi.spyOn(api.pages, "list").mockResolvedValue([]);
    vi.spyOn(api.pages, "search").mockResolvedValue([
      { page_id: 2, slug: "nas", title: "NAS", snippet: "a <mark>nas</mark> box" },
    ]);
    renderAt("/docs?q=nas");
    expect(await screen.findByText("In page text")).toBeTruthy();
    expect(await screen.findByRole("link", { name: /NAS/ })).toBeTruthy();
    expect((screen.getByLabelText("Search pages") as HTMLInputElement).value).toBe("nas");
  });

  it("opens the new page form from palette state", async () => {
    vi.spyOn(api.pages, "list").mockResolvedValue([]);
    const router = createMemoryRouter([{ path: "/docs", element: <Docs /> }], {
      initialEntries: [{ pathname: "/docs", state: { newPage: 1 } }],
    });
    render(<RouterProvider router={router} />);
    expect(await screen.findByRole("button", { name: /^Create/ })).toBeTruthy();
  });
});
