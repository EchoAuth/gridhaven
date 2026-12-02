import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import IngressImport from "./IngressImport";
import { exposure } from "./fixtures";
import { mockApi } from "../test/mockApi";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function setup(errors: { index: number; message: string }[] = []) {
  const onImported = vi.fn();
  const calls = mockApi((_url, init) => {
    const body = JSON.parse(init.body as string);
    return {
      body: {
        created: body.dry_run ? 1 : 1,
        unchanged: 0,
        errors,
        exposures: [exposure()],
      },
    };
  });
  render(<IngressImport canvasId={2} onClose={() => {}} onImported={onImported} />);
  return { calls, onImported };
}

const text = () => screen.getByLabelText("cloudflared config.yml");
const importBtn = () => screen.getByRole("button", { name: "Import" }) as HTMLButtonElement;

describe("IngressImport", () => {
  it("previews with dry_run true and imports with dry_run false", async () => {
    const { calls, onImported } = setup();
    expect(importBtn().disabled).toBe(true);
    fireEvent.change(text(), { target: { value: "ingress: []" } });
    expect(importBtn().disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    await screen.findByText("1 to create, 0 unchanged");
    expect(calls[0].body).toMatchObject({ canvas_id: 2, dry_run: true });
    expect(importBtn().disabled).toBe(false);
    fireEvent.click(importBtn());
    await waitFor(() => expect(onImported).toHaveBeenCalled());
    expect(calls[1].body).toMatchObject({ dry_run: false });
  });

  it("shows error entry indexes and keeps Import disabled", async () => {
    setup([{ index: 3, message: "service is missing" }]);
    fireEvent.change(text(), { target: { value: "ingress: []" } });
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(await screen.findByText("Entry 3")).toBeTruthy();
    expect(screen.getByText(/service is missing/)).toBeTruthy();
    expect(importBtn().disabled).toBe(true);
  });

  it("disables Import again after the content changes", async () => {
    setup();
    fireEvent.change(text(), { target: { value: "ingress: []" } });
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    await screen.findByText("1 to create, 0 unchanged");
    fireEvent.change(text(), { target: { value: "ingress: [] " } });
    expect(importBtn().disabled).toBe(true);
  });
});
