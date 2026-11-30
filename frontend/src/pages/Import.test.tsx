import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { routes } from "../routes";
import { SAMPLE_CSV } from "../imports/samples";

const summary = (o: Partial<Record<string, number>> = {}) => ({
  create: 5, update: 0, skip: 0, error: 0, links: 0, zones: 0, ...o,
});
const rows = (n: number, errAt?: number) =>
  Array.from({ length: n }, (_, i) => ({
    row: i + 2,
    label: `dev-${i}`,
    action: i === errAt ? "error" : "create",
    node_id: null,
    errors: i === errAt ? ["ip: not a valid address"] : [],
    changes: {},
  }));
const report = (over: object = {}) => ({
  dry_run: true, committed: false, summary: summary(), rows: rows(5), links: [], warnings: [], ...over,
});

let importReply: (body: Record<string, unknown>) => { status: number; body: unknown };
let importCalls: Record<string, unknown>[];

beforeEach(() => {
  localStorage.clear();
  importCalls = [];
  importReply = (b) => ({ status: 200, body: report({ dry_run: b.dry_run, committed: !b.dry_run }) });
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
  );
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      let status = 200;
      let body: unknown = [];
      if (url === "/api/meta") body = { app_name: "Gridhaven", version: "1" };
      else if (url === "/api/auth/status")
        body = { setup_required: false, authenticated: true, username: "admin", share: false };
      else if (url === "/api/canvases") body = [{ id: 1, name: "Home" }, { id: 2, name: "Lab" }];
      else if (url === "/api/imports") {
        const b = JSON.parse(init?.body as string) as Record<string, unknown>;
        importCalls.push(b);
        ({ status, body } = importReply(b));
      }
      return Promise.resolve({ ok: status < 400, status, statusText: "", json: () => Promise.resolve(body) });
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function mount(path = "/import") {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return render(<RouterProvider router={router} />);
}

async function paste(text = SAMPLE_CSV) {
  await screen.findByRole("option", { name: "Home" });
  fireEvent.click(screen.getByRole("button", { name: "Paste" }));
  fireEvent.change(screen.getByLabelText("CSV or JSON content"), { target: { value: text } });
}

const previewBtn = () => screen.getByRole("button", { name: /^Preview/ });

describe("Import page", () => {
  it("starts empty with Preview disabled", async () => {
    mount();
    await screen.findByRole("option", { name: "Home" });
    expect((previewBtn() as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("label,type,hostname,ip,mac,zone,parent,notes")).toBeTruthy();
  });

  it("preselects the canvas from the query string", async () => {
    mount("/import?canvas=2");
    await screen.findByRole("option", { name: "Lab" });
    expect((screen.getByLabelText("Target canvas") as HTMLSelectElement).value).toBe("2");
  });

  it("previews the sample CSV with dry_run and renders five rows", async () => {
    mount();
    await paste();
    fireEvent.click(previewBtn());
    expect(await screen.findByText("dev-4")).toBeTruthy();
    expect(importCalls[0]).toMatchObject({ dry_run: true, format: "csv", canvas_id: 1, mode: "skip" });
    expect(screen.getAllByRole("row").length).toBe(6);
    expect(screen.getByRole("button", { name: "Import 5 devices" })).toBeTruthy();
  });

  it("disables commit and shows row errors when summary.error > 0", async () => {
    importReply = () => ({
      status: 200,
      body: report({ summary: summary({ create: 4, error: 1 }), rows: rows(5, 2) }),
    });
    mount();
    await paste();
    fireEvent.click(previewBtn());
    expect(await screen.findByText("ip: not a valid address")).toBeTruthy();
    const btn = screen.getByRole("button", { name: "Fix 1 row with errors before importing" });
    expect((btn as HTMLButtonElement).disabled).toBe(true);
  });

  it("invalidates the preview when content changes", async () => {
    mount();
    await paste();
    fireEvent.click(previewBtn());
    const commit = await screen.findByRole("button", { name: "Import 5 devices" });
    expect((commit as HTMLButtonElement).disabled).toBe(false);
    fireEvent.change(screen.getByLabelText("CSV or JSON content"), { target: { value: `${SAMPLE_CSV}\n` } });
    expect(screen.getByText("Preview is out of date")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Import 5 devices" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("commits with dry_run false and links to the canvas", async () => {
    mount();
    await paste();
    fireEvent.click(previewBtn());
    fireEvent.click(await screen.findByRole("button", { name: "Import 5 devices" }));
    const link = await screen.findByRole("link", { name: "Open canvas" });
    expect(link.getAttribute("href")).toBe("/canvas/1");
    expect(importCalls[1]).toMatchObject({ dry_run: false });
  });

  it("shows the 422 detail in an error panel with Retry", async () => {
    importReply = () => ({ status: 422, body: { detail: "Missing header: label" } });
    mount();
    await paste();
    fireEvent.click(previewBtn());
    expect((await screen.findByRole("alert")).textContent).toContain("Missing header: label");
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
    await waitFor(() => expect(importCalls.length).toBe(1));
  });

  it("renders the returned report when a commit is rejected", async () => {
    mount();
    await paste();
    fireEvent.click(previewBtn());
    const commit = await screen.findByRole("button", { name: "Import 5 devices" });
    importReply = () => ({
      status: 422,
      body: report({ dry_run: false, summary: summary({ create: 4, error: 1 }), rows: rows(5, 0) }),
    });
    fireEvent.click(commit);
    expect(await screen.findByText("ip: not a valid address")).toBeTruthy();
    expect(screen.getByText(/Nothing was imported/)).toBeTruthy();
  });
});
