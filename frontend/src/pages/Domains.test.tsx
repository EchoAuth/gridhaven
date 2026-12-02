import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import Domains from "./Domains";
import { domain, record } from "../domains/fixtures";
import { mockApi, type Handler } from "../test/mockApi";
import { ReadOnlyContext } from "../auth/readOnly";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function setup(entry: string, handler: Handler, readOnly = false) {
  const calls = mockApi((url, init) => {
    const r = handler(url, init);
    if (r) return r;
    if (url === "/api/canvases") return { body: [{ id: 2, name: "Lab" }] };
    return undefined;
  });
  const out = render(
    <ReadOnlyContext.Provider value={{ readOnly, base: "" }}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/domains" element={<Domains />} />
          <Route path="/domains/:id" element={<Domains />} />
        </Routes>
      </MemoryRouter>
    </ReadOnlyContext.Provider>,
  );
  return { ...out, calls };
}

const list =
  (rows: unknown[] = [domain()]): Handler =>
  (url) =>
    url.startsWith("/api/domains?") ? { body: rows } : undefined;

describe("Domains list", () => {
  it("shows loading skeleton", () => {
    setup("/domains", list());
    expect(screen.getAllByRole("status")[0].textContent).toContain("Loading domains");
  });

  it("shows the empty state", async () => {
    setup("/domains", list([]));
    expect(await screen.findByText("No domains on this canvas")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Add domain" }).length).toBe(1);
  });

  it("shows an error with Retry", async () => {
    let fail = true;
    setup("/domains", (url, init) => {
      if (url.startsWith("/api/domains?") && fail) return { status: 500, body: { detail: "boom" } };
      return list()(url, init);
    });
    expect((await screen.findByRole("alert")).textContent).toContain("boom");
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("example.net")).toBeTruthy();
  });

  it("shows expired rows with text and the summary", async () => {
    setup(
      "/domains",
      list([
        domain(),
        domain({ id: 2, name: "old.example", days_left: -3, expiry_state: "expired" }),
        domain({ id: 3, name: "soon.example", days_left: 12, expiry_state: "warning" }),
      ]),
    );
    const row = (await screen.findByText("old.example")).closest("tr")!;
    expect(within(row).getByText(/Expired 3 days ago/)).toBeTruthy();
    expect(screen.getByText(/3 domains, 1 expiring within 30 days, 1 expired/)).toBeTruthy();
  });

  it("filters to expiring domains", async () => {
    setup(
      "/domains",
      list([domain(), domain({ id: 2, name: "old.example", days_left: -3, expiry_state: "expired" })]),
    );
    await screen.findByText("old.example");
    fireEvent.click(screen.getByLabelText("Expiring only"));
    expect(screen.queryByText("example.net")).toBeNull();
    expect(screen.getByText("old.example")).toBeTruthy();
  });

  it("creates a domain with canvas_id", async () => {
    const { calls } = setup("/domains?new=1", (url, init) => {
      if (init.method === "POST" && url === "/api/domains") return { status: 201, body: domain({ id: 9 }) };
      return list()(url, init);
    });
    fireEvent.change(await screen.findByLabelText("Domain name"), { target: { value: "new.example" } });
    fireEvent.click(screen.getByRole("button", { name: "Create domain" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST" && c.url === "/api/domains")).toBe(true));
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.body).toMatchObject({ canvas_id: 2, name: "new.example" });
  });

  it("shows a 409 detail inline", async () => {
    setup("/domains?new=1", (url, init) => {
      if (init.method === "POST") return { status: 409, body: { detail: "Domain already exists" } };
      return list()(url, init);
    });
    fireEvent.change(await screen.findByLabelText("Domain name"), { target: { value: "example.net" } });
    fireEvent.click(screen.getByRole("button", { name: "Create domain" }));
    expect(await screen.findByText("Domain already exists")).toBeTruthy();
  });

  it("deletes after confirming", async () => {
    const { calls } = setup("/domains", (url, init) => {
      if (init.method === "DELETE") return { status: 204 };
      return list()(url, init);
    });
    fireEvent.click(await screen.findByRole("button", { name: "Delete example.net" }));
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Delete domain" }));
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE" && c.url === "/api/domains/1")).toBe(true));
  });

  it("hides mutating controls in share mode", async () => {
    setup("/domains?new=1", list(), true);
    await screen.findByText("example.net");
    expect(screen.queryByRole("button", { name: /Add domain|Edit|Delete/ })).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("Domain detail", () => {
  const detail: Handler = (url, init) => {
    if (url === "/api/domains/1") return { body: domain() };
    if (url === "/api/domains/1/records" && init.method !== "POST") return { body: [record()] };
    if (url === "/api/canvases/2") return { body: { id: 2, name: "Lab", nodes: [{ id: 10, label: "nas-01" }] } };
    return undefined;
  };

  it("links the device and creates a record named @", async () => {
    const { calls } = setup("/domains/1", (url, init) => {
      if (init.method === "POST") return { status: 201, body: record({ id: 6 }) };
      return detail(url, init);
    });
    const link = await screen.findByRole("link", { name: "nas-01" });
    expect(link.getAttribute("href")).toBe("/canvas/2?node=10");
    fireEvent.click(screen.getByRole("button", { name: "Add record" }));
    fireEvent.change(await screen.findByLabelText("Value"), { target: { value: "10.0.0.7" } });
    fireEvent.click(screen.getByRole("button", { name: "Create record" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
    expect(calls.find((c) => c.method === "POST")!.body).toMatchObject({ name: "@", type: "A", value: "10.0.0.7" });
  });

  it("blocks a bad IPv4 for an A record", async () => {
    const { calls } = setup("/domains/1", detail);
    fireEvent.click(await screen.findByRole("button", { name: "Add record" }));
    fireEvent.change(await screen.findByLabelText("Value"), { target: { value: "nas" } });
    fireEvent.click(screen.getByRole("button", { name: "Create record" }));
    expect((await screen.findByText(/needs an IPv4 address/)).textContent).toBeTruthy();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("shows Domain not found", async () => {
    setup("/domains/999", (url) =>
      url === "/api/domains/999" ? { status: 404, body: { detail: "Not found" } } : undefined,
    );
    expect(await screen.findByRole("heading", { name: "Domain not found" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to domains" })).toBeTruthy();
  });
});
