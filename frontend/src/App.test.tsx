import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "./App";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("App", () => {
  it("shows connecting, then the app name and version", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ app_name: "Test Name", version: "9.9.9" }),
      }),
    );
    render(<App />);
    expect(screen.getByText("Connecting...")).toBeTruthy();
    const heading = await screen.findByRole("heading", { level: 1 });
    expect(heading.textContent).toBe("Test Name");
    expect(screen.getByText("9.9.9")).toBeTruthy();
  });

  it("shows an error and retries", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ app_name: "Back Again", version: "1.0.0" }),
      });
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);
    expect((await screen.findByRole("alert")).textContent).toBe("Backend unreachable");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Back Again");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
