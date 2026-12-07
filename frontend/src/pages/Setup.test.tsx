import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { routes } from "../routes";
import { mockApi, status, type Handler } from "../test/mockApi";

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function mount(setup: Handler, path = "/setup") {
  let created = false;
  const calls = mockApi((url, init) => {
    if (url === "/api/auth/status")
      return { body: created ? status() : status({ setup_required: true, authenticated: false, username: null }) };
    if (url === "/api/auth/setup") {
      const r = setup(url, init);
      if (r && (r.status ?? 200) < 400) created = true;
      return r;
    }
    return undefined;
  });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return { router, calls };
}

async function fill(pw = "long enough pw", confirm = pw) {
  fireEvent.change(await screen.findByLabelText("Username"), { target: { value: "admin" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: pw } });
  fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: confirm } });
  fireEvent.click(screen.getByRole("button", { name: "Create admin" }));
}

describe("Setup", () => {
  it("shows the one-line lede and new-password autocomplete", async () => {
    mount(() => ({ body: { username: "admin" } }));
    expect(await screen.findByText("Create the admin account for this instance")).toBeTruthy();
    expect(screen.getByLabelText("Password").getAttribute("autocomplete")).toBe("new-password");
  });

  it("blocks a short password with an inline error and sends nothing", async () => {
    const { calls } = mount(() => ({ body: { username: "admin" } }));
    await fill("short");
    expect(await screen.findByText("Use at least 10 characters")).toBeTruthy();
    expect(calls.some((c) => c.url === "/api/auth/setup")).toBe(false);
  });

  it("blocks a mismatched confirmation", async () => {
    const { calls } = mount(() => ({ body: { username: "admin" } }));
    await fill("long enough pw", "long enough px");
    expect(await screen.findByText("Passwords do not match")).toBeTruthy();
    expect(calls.some((c) => c.url === "/api/auth/setup")).toBe(false);
  });

  it("creates the admin and lands on /canvas", async () => {
    const { router, calls } = mount(() => ({ status: 201, body: { username: "admin" } }));
    await fill();
    await waitFor(() => expect(router.state.location.pathname).toBe("/canvas"));
    expect(calls.find((c) => c.url === "/api/auth/setup")?.body).toEqual({
      username: "admin",
      password: "long enough pw",
    });
  });

  it("shows the exists state with a login link on 409", async () => {
    mount(() => ({ status: 409, body: { detail: "Admin exists" } }));
    await fill();
    expect(await screen.findByText("An admin already exists")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to sign in" }).getAttribute("href")).toBe("/login");
  });

  it("shows other errors as a message and re-enables the button", async () => {
    mount(() => ({ status: 500, body: { detail: "Disk full" } }));
    await fill();
    expect(await screen.findByText("Disk full")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Create admin" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("asks for the setup token when the server requires one and sends it", async () => {
    const calls = mockApi((url) => {
      if (url === "/api/auth/status")
        return {
          body: status({ setup_required: true, setup_token_required: true, authenticated: false, username: null }),
        };
      if (url === "/api/auth/setup") return { status: 201, body: { username: "admin" } };
      return undefined;
    });
    const router = createMemoryRouter(routes, { initialEntries: ["/setup"] });
    render(<RouterProvider router={router} />);
    fireEvent.change(await screen.findByLabelText("Setup token"), { target: { value: "tok-123" } });
    await fill();
    await waitFor(() => expect(router.state.location.pathname).toBe("/canvas"));
    expect(calls.find((c) => c.url === "/api/auth/setup")?.body).toEqual({
      username: "admin",
      password: "long enough pw",
      setup_token: "tok-123",
    });
  });

  it("does not show a token field when none is required", async () => {
    mount(() => ({ body: { username: "admin" } }));
    await screen.findByLabelText("Username");
    expect(screen.queryByLabelText("Setup token")).toBeNull();
  });
});
