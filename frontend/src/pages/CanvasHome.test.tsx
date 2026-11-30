import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import CanvasHome from "./CanvasHome";

const canvas = {
  id: 1,
  name: "Home lab",
  description: "Rack and VLANs",
  is_default: true,
  viewport: { x: 0, y: 0, zoom: 1 },
  node_count: 12,
  link_count: 7,
  created_at: "",
  updated_at: "",
};

const ok = (status: number, body: unknown) => ({
  ok: true,
  status,
  statusText: "",
  json: () => Promise.resolve(body),
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("CanvasHome", () => {
  it("shows a loading status first", () => {
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(new Promise(() => {})));
    render(
      <MemoryRouter>
        <CanvasHome />
      </MemoryRouter>,
    );
    expect(screen.getByRole("status").textContent).toContain("Loading canvases");
  });

  it("shows the error and refetches on Retry", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        statusText: "",
        json: () => Promise.resolve({ detail: "Database offline" }),
      })
      .mockResolvedValueOnce(ok(200, [canvas]));
    vi.stubGlobal("fetch", fetchMock);
    render(
      <MemoryRouter>
        <CanvasHome />
      </MemoryRouter>,
    );
    expect((await screen.findByRole("alert")).textContent).toContain("Database offline");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Home lab")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("empty state posts a new canvas, then lists", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ok(200, []))
      .mockResolvedValueOnce(ok(201, { ...canvas, name: "Untitled canvas" }))
      .mockResolvedValueOnce(ok(200, [{ ...canvas, name: "Untitled canvas" }]));
    vi.stubGlobal("fetch", fetchMock);
    render(
      <MemoryRouter>
        <CanvasHome />
      </MemoryRouter>,
    );
    expect(await screen.findByText("No canvases yet")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "New canvas" }));
    expect(await screen.findByText("Untitled canvas")).toBeTruthy();
    const post = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(post[1].method).toBe("POST");
    expect(post[1].body).toBe(JSON.stringify({ name: "Untitled canvas" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
  });

  it("renders name and counts when ready", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(200, [canvas])));
    render(
      <MemoryRouter>
        <CanvasHome />
      </MemoryRouter>,
    );
    expect(await screen.findByText("Home lab")).toBeTruthy();
    expect(screen.getByText("12")).toBeTruthy();
    expect(screen.getByText("7")).toBeTruthy();
    expect(screen.getByText("Default")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Home lab" }).getAttribute("href")).toBe("/canvas/1");
  });
});
