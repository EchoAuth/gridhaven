import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import TokensSection from "./TokensSection";
import { stubFetch } from "./testutil";

const row = { id: 1, name: "ci", prefix: "gh_ab12", created_at: "2026-11-01T00:00:00Z", last_used_at: null };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("TokensSection", () => {
  it("lists tokens with Never for unused", async () => {
    stubFetch(() => ({ body: [row] }));
    render(<TokensSection />);
    expect(await screen.findByText("ci")).toBeTruthy();
    expect(screen.getByText("gh_ab12…")).toBeTruthy();
    expect(screen.getByText("Never")).toBeTruthy();
  });

  it("shows the empty state", async () => {
    stubFetch(() => ({ body: [] }));
    render(<TokensSection />);
    expect(await screen.findByText(/No API tokens/)).toBeTruthy();
  });

  it("rejects an empty name without a request", async () => {
    const f = stubFetch(() => ({ body: [] }));
    render(<TokensSection />);
    await screen.findByText(/No API tokens/);
    fireEvent.click(screen.getByRole("button", { name: "Create token" }));
    expect(screen.getByText("Enter a token name.")).toBeTruthy();
    expect(f.mock.calls.filter((c) => c[1]?.method === "POST").length).toBe(0);
  });

  it("creates a token, shows the secret once, drops it on Done", async () => {
    const f = stubFetch((m) =>
      m === "POST"
        ? { status: 201, body: { ...row, id: 2, name: "new", token: "gh_SECRETVALUE" } }
        : { body: [] },
    );
    render(<TokensSection />);
    await screen.findByText(/No API tokens/);
    fireEvent.change(screen.getByLabelText("Token name"), { target: { value: " new " } });
    fireEvent.click(screen.getByRole("button", { name: "Create token" }));
    const secret = (await screen.findByLabelText("New token")) as HTMLInputElement;
    expect(secret.value).toBe("gh_SECRETVALUE");
    expect(screen.getByText("Copy this token now. It will not be shown again.")).toBeTruthy();
    const post = f.mock.calls.find((c) => c[1]?.method === "POST")!;
    expect(JSON.parse(post[1].body)).toEqual({ name: "new" });
    expect(screen.getByText("new")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(document.body.innerHTML).not.toContain("SECRETVALUE");
  });

  it("revokes only after confirm", async () => {
    const f = stubFetch((m) => (m === "DELETE" ? { status: 204 } : { body: [row] }));
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    render(<TokensSection />);
    const btn = await screen.findByRole("button", { name: "Revoke ci" });
    fireEvent.click(btn);
    expect(confirm).toHaveBeenCalledWith("Revoke token ci? Clients using it stop working immediately.");
    expect(f.mock.calls.some((c) => c[1]?.method === "DELETE")).toBe(false);
    fireEvent.click(btn);
    await waitFor(() => expect(screen.queryByText("ci")).toBeNull());
    expect(f.mock.calls.some((c) => c[0] === "/api/tokens/1" && c[1]?.method === "DELETE")).toBe(true);
  });

  it("shows an error with Retry on failure and on malformed data", async () => {
    stubFetch(() => ({ status: 500, body: { detail: "boom" } }));
    render(<TokensSection />);
    expect(await screen.findByText("boom")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
    cleanup();
    stubFetch(() => ({ body: {} }));
    render(<TokensSection />);
    expect(await screen.findByText("Unexpected response")).toBeTruthy();
  });
});
