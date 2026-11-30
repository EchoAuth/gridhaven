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

const anon = { body: status({ authenticated: false, username: null }) };

function mount(path: string, login: Handler) {
  const calls = mockApi((url, init) => {
    if (url === "/api/auth/status") return anon;
    if (url === "/api/auth/login") return login(url, init);
    return undefined;
  });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return { router, calls };
}

async function submit(user = "admin", pw = "correct horse") {
  fireEvent.change(await screen.findByLabelText("Username"), { target: { value: user } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: pw } });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
}

describe("Login", () => {
  it("uses autocomplete hints and labels above inputs", async () => {
    mount("/login", () => ({ body: { username: "admin" } }));
    expect((await screen.findByLabelText("Username")).getAttribute("autocomplete")).toBe("username");
    expect(screen.getByLabelText("Password").getAttribute("autocomplete")).toBe("current-password");
  });

  it("returns to the next path after a successful login", async () => {
    const { router, calls } = mount("/login?next=%2Fdocs", () => ({ body: { username: "admin" } }));
    await submit();
    await waitFor(() => expect(router.state.location.pathname).toBe("/docs"));
    expect(calls.find((c) => c.url === "/api/auth/login")?.body).toEqual({
      username: "admin",
      password: "correct horse",
    });
  });

  it("falls back to /canvas for a foreign next", async () => {
    const { router } = mount("/login?next=https%3A%2F%2Fevil.example", () => ({ body: { username: "admin" } }));
    await submit();
    await waitFor(() => expect(router.state.location.pathname).toBe("/canvas"));
  });

  it("shows an inline error on 401, clears and focuses the password, and stays put", async () => {
    const { router } = mount("/login", () => ({ status: 401, body: { detail: "Invalid credentials" } }));
    await submit("admin", "wrong");
    expect(await screen.findByText("Invalid username or password")).toBeTruthy();
    const pw = screen.getByLabelText("Password") as HTMLInputElement;
    expect(pw.value).toBe("");
    expect(document.activeElement).toBe(pw);
    expect(router.state.location.pathname).toBe("/login");
  });

  it("goes to /setup on 409", async () => {
    const { router } = mount("/login", () => ({ status: 409, body: { detail: "Setup required" } }));
    await submit();
    await waitFor(() => expect(router.state.location.pathname).toBe("/setup"));
  });

  it("redirects away when already authenticated", async () => {
    mockApi((url) => (url === "/api/auth/status" ? { body: status() } : undefined));
    const router = createMemoryRouter(routes, { initialEntries: ["/login?next=%2Fdocs"] });
    render(<RouterProvider router={router} />);
    await waitFor(() => expect(router.state.location.pathname).toBe("/docs"));
  });
});
