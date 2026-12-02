import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import LeaseImport from "./LeaseImport";
import { lease } from "./fixtures";
import { mockApi } from "../test/mockApi";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function setup(errors: { line: number; message: string }[] = []) {
  const onImported = vi.fn();
  const calls = mockApi((url) =>
    url === "/api/ip/leases/import"
      ? {
          body: {
            created: 1,
            updated: 0,
            unchanged: 2,
            errors,
            leases: [lease()],
          },
        }
      : undefined,
  );
  render(
    <LeaseImport canvasId={2} onClose={vi.fn()} onImported={onImported} />,
  );
  const text = screen.getByLabelText("Lease data");
  fireEvent.change(text, {
    target: { value: "1700000000 aa:bb:cc:00:01:20 10.0.0.120 laptop *" },
  });
  return { calls, onImported, text };
}

const imports = (calls: ReturnType<typeof mockApi>) =>
  calls.filter((c) => c.url === "/api/ip/leases/import");

describe("LeaseImport", () => {
  it("previews with dry_run true and shows counts and leases", async () => {
    const { calls } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(
      await screen.findByText(/1 to create, 0 to update, 2 unchanged/),
    ).toBeTruthy();
    expect(imports(calls)[0].body).toMatchObject({
      canvas_id: 2,
      format: "dnsmasq",
      dry_run: true,
    });
    expect(screen.getByText("10.0.0.120")).toBeTruthy();
  });

  it("lists errors with line numbers and keeps Import disabled", async () => {
    setup([{ line: 3, message: "bad MAC" }]);
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(await screen.findByText("Line 3")).toBeTruthy();
    expect(screen.getByText(/bad MAC/)).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Import" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it("disables Import before a preview and after editing, then imports with dry_run false", async () => {
    const { calls, onImported, text } = setup();
    const btn = () =>
      screen.getByRole("button", { name: "Import" }) as HTMLButtonElement;
    expect(btn().disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    await waitFor(() => expect(btn().disabled).toBe(false));
    fireEvent.change(text, { target: { value: "changed" } });
    expect(btn().disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    await waitFor(() => expect(btn().disabled).toBe(false));
    fireEvent.click(btn());
    await waitFor(() => expect(onImported).toHaveBeenCalled());
    const last = imports(calls).at(-1)!;
    expect(last.body).toMatchObject({ dry_run: false, content: "changed" });
  });
});
