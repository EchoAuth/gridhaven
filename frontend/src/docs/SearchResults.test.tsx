import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import SearchResults from "./SearchResults";
import { api } from "../api/client";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const show = (q: string) =>
  render(
    <MemoryRouter>
      <SearchResults q={q} />
    </MemoryRouter>,
  );

describe("SearchResults", () => {
  it("lists results with highlighted snippets", async () => {
    vi.spyOn(api.pages, "search").mockResolvedValue([
      { page_id: 1, slug: "net", title: "Network", snippet: "the <mark>rout</mark>er" },
    ]);
    const { container } = show("rout");
    expect(screen.getByRole("status")).toBeTruthy();
    const link = await screen.findByRole("link", { name: /Network/ });
    expect(link.getAttribute("href")).toBe("/docs/net");
    expect(container.querySelector("mark")?.textContent).toBe("rout");
  });

  it("shows the empty state", async () => {
    vi.spyOn(api.pages, "search").mockResolvedValue([]);
    show("zzz");
    expect(await screen.findByText("No page text matches “zzz”.")).toBeTruthy();
  });

  it("shows an error and retries", async () => {
    const search = vi.spyOn(api.pages, "search").mockRejectedValue(new Error("boom"));
    show("x");
    expect((await screen.findByRole("alert")).textContent).toContain("boom");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await vi.waitFor(() => expect(search).toHaveBeenCalledTimes(2));
  });
});
