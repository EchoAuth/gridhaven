import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ShareSection from "./ShareSection";
import { stubFetch } from "./testutil";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("ShareSection", () => {
  it("enables and shows the full URL once", async () => {
    stubFetch((m) =>
      m === "POST"
        ? { body: { enabled: true, created_at: "2026-11-30T10:00:00Z", key: "abc123" } }
        : { body: { enabled: false, created_at: null } },
    );
    render(<ShareSection />);
    expect(await screen.findByText("Disabled")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Enable share link" }));
    const field = (await screen.findByLabelText("Share URL")) as HTMLInputElement;
    expect(field.value.endsWith("/share/abc123")).toBe(true);
    expect(screen.getByText("Shown once")).toBeTruthy();
    expect(screen.getByText("Enabled")).toBeTruthy();
  });

  it("shows the active note after reload and disables after confirm", async () => {
    const f = stubFetch((m) =>
      m === "DELETE" ? { status: 204 } : { body: { enabled: true, created_at: "2026-11-30T10:00:00Z" } },
    );
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<ShareSection />);
    expect(await screen.findByText("Link active. Rotate to get a new URL.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Disable" }));
    await waitFor(() => expect(screen.getByText("Disabled")).toBeTruthy());
    expect(confirm).toHaveBeenCalled();
    expect(f.mock.calls.some((c) => c[0] === "/api/share" && c[1]?.method === "DELETE")).toBe(true);
  });

  it("does not disable when confirm is cancelled", async () => {
    const f = stubFetch(() => ({ body: { enabled: true, created_at: null } }));
    vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<ShareSection />);
    fireEvent.click(await screen.findByRole("button", { name: "Disable" }));
    expect(f.mock.calls.some((c) => c[1]?.method === "DELETE")).toBe(false);
  });

  it("shows an error with Retry", async () => {
    stubFetch(() => ({ status: 500, body: { detail: "nope" } }));
    render(<ShareSection />);
    expect(await screen.findByText("nope")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });
});
