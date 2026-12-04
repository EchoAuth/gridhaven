import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, useLocation } from "react-router";
import type { HardwareOut, HardwareRow } from "../api/types";
import { expectNoA11yViolations } from "../test/a11y";

const { listHardware } = vi.hoisted(() => ({ listHardware: vi.fn() }));
vi.mock("../api/client", async (orig) => ({
  ...(await orig<typeof import("../api/client")>()),
  listHardware,
}));

import Hardware from "./Hardware";

function row(over: Partial<HardwareRow> = {}): HardwareRow {
  return {
    node_id: 11,
    name: "alpha",
    canvas_id: 2,
    zone_id: null,
    model_slug: "dell-r740",
    cpu_model: "Xeon Silver 4210",
    cpu_cores: 10,
    cpu_threads: 20,
    ram_installed_gb: 128,
    ram_slots_free: 4,
    storage_gb: 4000,
    storage_count: 2,
    nic_count: 4,
    ...over,
  };
}

const rows: HardwareRow[] = [
  row(),
  row({
    node_id: 12,
    name: "bravo",
    canvas_id: 3,
    model_slug: null,
    cpu_model: "Ryzen 5 5600",
    cpu_cores: null,
    cpu_threads: null,
    ram_installed_gb: null,
    ram_slots_free: null,
    storage_gb: 500,
    storage_count: 1,
    nic_count: 0,
  }),
];

const out = (
  r = rows,
  over: Partial<HardwareOut["totals"]> = {},
): HardwareOut => ({
  totals: {
    devices: r.length,
    with_specs: r.length,
    cores: 10,
    threads: 20,
    ram_gb: 128,
    storage_gb: 4500,
    ...over,
  },
  rows: r,
});

function Where() {
  const l = useLocation();
  return <output data-testid="where">{l.pathname + l.search}</output>;
}
function setup(entry = "/hardware") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Hardware />
      <Where />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  listHardware.mockReset();
  listHardware.mockResolvedValue(out());
});
afterEach(cleanup);

const bodyNames = () =>
  within(screen.getByRole("table"))
    .getAllByRole("rowheader")
    .map((t) => t.textContent);

describe("Hardware", () => {
  it("shows a skeleton while loading", () => {
    listHardware.mockReturnValue(new Promise(() => undefined));
    setup();
    expect(screen.getByText("Loading hardware")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("shows the error and retries", async () => {
    listHardware.mockRejectedValueOnce(new Error("boom"));
    setup();
    expect((await screen.findByRole("alert")).textContent).toContain("boom");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("table")).toBeTruthy();
    expect(listHardware).toHaveBeenCalledTimes(2);
  });

  it("shows the empty state with links", async () => {
    listHardware.mockResolvedValue(out([], { devices: 0, with_specs: 0 }));
    setup();
    expect(await screen.findByText("No devices yet")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: /map/i }).getAttribute("href"),
    ).toBe("/");
    expect(
      screen.getByRole("link", { name: /import/i }).getAttribute("href"),
    ).toBe("/import");
  });

  it("notes when no specs are recorded but still shows the table", async () => {
    listHardware.mockResolvedValue(out(rows, { with_specs: 0 }));
    setup();
    expect((await screen.findByRole("note")).textContent).toContain(
      "No installed specs recorded yet.",
    );
    expect(screen.getByRole("table")).toBeTruthy();
  });

  it("formats totals and nulls", async () => {
    setup();
    await screen.findByRole("table");
    expect(screen.getByText("128 GB", { selector: "dd" })).toBeTruthy();
    expect(screen.getByText("4.5 TB", { selector: "dd" })).toBeTruthy();
    const bravo = screen.getByText("bravo").closest("tr") as HTMLElement;
    expect(within(bravo).getAllByText("none recorded").length).toBeGreaterThan(
      0,
    );
    expect(within(bravo).getByText("500 GB")).toBeTruthy();
  });

  it("sorts server-side, desc first then flipping", async () => {
    setup();
    await screen.findByRole("table");
    fireEvent.click(screen.getByRole("button", { name: /Cores/ }));
    await waitFor(() =>
      expect(listHardware).toHaveBeenLastCalledWith({
        sort: "cores",
        dir: "desc",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: /Cores/ }));
    await waitFor(() =>
      expect(listHardware).toHaveBeenLastCalledWith({
        sort: "cores",
        dir: "asc",
      }),
    );
    expect(
      screen
        .getByRole("columnheader", { name: /Cores/ })
        .getAttribute("aria-sort"),
    ).toBe("ascending");
  });

  it("sorts Name ascending first", async () => {
    setup();
    await screen.findByRole("table");
    fireEvent.click(screen.getByRole("button", { name: /^Name/ }));
    await waitFor(() =>
      expect(listHardware).toHaveBeenLastCalledWith({
        sort: "name",
        dir: "asc",
      }),
    );
  });

  it("filters by name search on the client", async () => {
    setup();
    await screen.findByRole("table");
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "RYZEN" },
    });
    await waitFor(() => expect(bodyNames()).toEqual(["bravo"]));
    expect(listHardware).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "zzz" },
    });
    expect(await screen.findByText("No devices match")).toBeTruthy();
    fireEvent.click(
      screen.getAllByRole("button", { name: "Clear filters" })[0],
    );
    await waitFor(() => expect(bodyNames()).toEqual(["alpha", "bravo"]));
  });

  it("debounces the tag and puts sort and tag in the CSV link", async () => {
    setup("/hardware?sort=ram&dir=desc");
    await screen.findByRole("table");
    fireEvent.change(screen.getByPlaceholderText("Tag"), {
      target: { value: "prod" },
    });
    await waitFor(() =>
      expect(listHardware).toHaveBeenLastCalledWith({
        tag: "prod",
        sort: "ram",
        dir: "desc",
      }),
    );
    const href = screen
      .getByRole("link", { name: "Export CSV" })
      .getAttribute("href");
    expect(href).toContain("/api/hardware.csv?");
    expect(href).toContain("tag=prod");
    expect(href).toContain("sort=ram");
    expect(href).toContain("dir=desc");
  });

  it("opens the node on the canvas from a row", async () => {
    setup();
    await screen.findByRole("table");
    fireEvent.click(screen.getByText("alpha").closest("tr") as HTMLElement);
    expect(screen.getByTestId("where").textContent).toContain(
      "/canvas/2?node=11",
    );
  });

  it("opens on Enter from a focused row", async () => {
    setup();
    await screen.findByRole("table");
    fireEvent.keyDown(screen.getByText("bravo").closest("tr") as HTMLElement, {
      key: "Enter",
    });
    expect(screen.getByTestId("where").textContent).toContain(
      "/canvas/3?node=12",
    );
  });

  it("has no a11y violations", async () => {
    const { container } = setup();
    await screen.findByRole("table");
    await expectNoA11yViolations(container);
  });
});
