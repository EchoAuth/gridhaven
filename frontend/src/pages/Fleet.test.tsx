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
import Fleet from "./Fleet";
import { api } from "../api/client";
import type { FleetListParams, FleetOut, FleetRow } from "../api/types";
import { expectNoA11yViolations } from "../test/a11y";

function row(over: Partial<FleetRow> = {}): FleetRow {
  return {
    id: 1,
    name: "alpha",
    hostname: "alpha.lan",
    version: "0.2.0",
    last_seen_at: new Date(Date.now() - 20_000).toISOString(),
    node_id: 30,
    online: true,
    machine_id: null,
    os: "Debian 12",
    canvas_id: 2,
    latest: null,
    health: "ok",
    problems: [],
    tags: ["prod"],
    zone_id: 3,
    zone_name: "Rack A",
    load1: 0.5,
    cpu_pct: 10,
    mem_pct: 40,
    disk_pct: 50,
    uptime_s: 90_000,
    containers_up: 3,
    containers_total: 4,
    updates_pending: 0,
    updates_security: 0,
    outdated: false,
    cert_days_min: 60,
    spark: { cpu: [10, null, 20], mem: [40, 41, 42] },
    ...over,
  };
}

const rows: FleetRow[] = [
  row(),
  row({
    id: 2,
    name: "bravo",
    hostname: null,
    online: false,
    health: "ok",
    cpu_pct: 90,
    zone_id: 4,
    zone_name: "Rack B",
    tags: ["edge"],
    node_id: null,
    canvas_id: null,
    uptime_s: null,
    cert_days_min: 2,
    last_seen_at: null,
  }),
  row({
    id: 3,
    name: "charlie",
    health: "warn",
    problems: ["disk / 93%"],
    cpu_pct: 50,
    zone_id: null,
    zone_name: null,
    tags: [],
    updates_pending: 5,
    updates_security: 2,
    cert_days_min: 10,
    node_id: 32,
  }),
  row({
    id: 4,
    name: "delta",
    health: "degraded",
    cpu_pct: null,
    node_id: 33,
    zone_id: 3,
    zone_name: "Rack A",
  }),
];

const out = (r: FleetRow[] = rows): FleetOut => ({
  counters: {
    total: r.length,
    online: r.filter((x) => x.online).length,
    offline: r.filter((x) => !x.online).length,
    problems: 2,
    need_updates: 1,
    outdated: r.filter((x) => x.outdated).length,
  },
  rows: r,
});

function Where() {
  const l = useLocation();
  return <output data-testid="where">{l.pathname + l.search}</output>;
}
function setup(entry = "/fleet") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Fleet />
      <Where />
    </MemoryRouter>,
  );
}
const names = () =>
  within(screen.getByRole("table"))
    .getAllByRole("rowheader")
    .map((th) => th.querySelector(".fl-name__main")?.textContent);

let list: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  list = vi.spyOn(api.fleet, "list").mockResolvedValue(out());
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Fleet outdated", () => {
  it("marks only outdated rows and shows the counter", async () => {
    list.mockResolvedValue(
      out([
        row({ id: 1, name: "alpha", version: "0.1.0", outdated: true }),
        row({ id: 2, name: "bravo" }),
      ]),
    );
    vi.spyOn(api, "agentRelease").mockResolvedValue({
      latest_version: "0.2.0",
      sha256: null,
      outdated: 1,
      total: 2,
      rollout_pct: 100,
      rollout_source: "env",
      eligible: 1,
    });
    setup();
    await screen.findByRole("table");
    const chips = screen.getAllByText("Outdated");
    expect(chips).toHaveLength(1);
    await waitFor(() =>
      expect(chips[0].getAttribute("title")).toBe("Latest is 0.2.0"),
    );
    const counter = screen.getByRole("button", { name: /Outdated agents/ });
    expect(counter.textContent).toContain("1");
    fireEvent.click(counter);
    expect(screen.getByTestId("where").textContent).toContain("outdated=1");
    expect(names()).toEqual(["alpha"]);
  });
});

describe("Fleet", () => {
  it("renders rows, counters and dashes for null metrics; default sort is status", async () => {
    const { container } = setup();
    await screen.findByRole("table");
    expect(names()).toEqual(["bravo", "delta", "charlie", "alpha"]);
    const counters = within(
      screen.getByRole("group", { name: "Fleet counters" }),
    );
    expect(counters.getByRole("button", { name: /Total\s*4/ })).toBeTruthy();
    expect(counters.getByRole("button", { name: /Offline\s*1/ })).toBeTruthy();
    expect(
      counters.getByRole("button", { name: /Outdated agents\s*0/ }),
    ).toBeTruthy();
    const delta = screen.getByText("delta").closest("tr")!;
    expect(within(delta).getAllByText("—").length).toBeGreaterThan(0);
    expect(
      within(screen.getByText("alpha").closest("tr")!).getByText("3/4"),
    ).toBeTruthy();
    expect(screen.getByText("2s")).toBeTruthy();
    expect(
      screen
        .getByRole("columnheader", { name: /Status/ })
        .getAttribute("aria-sort"),
    ).toBe("ascending");
    await expectNoA11yViolations(container);
  });

  it("sorts by a header click and sets aria-sort", async () => {
    setup();
    await screen.findByRole("table");
    fireEvent.click(screen.getByRole("button", { name: /CPU %/ }));
    expect(
      screen
        .getByRole("columnheader", { name: /CPU %/ })
        .getAttribute("aria-sort"),
    ).toBe("descending");
    expect(names()).toEqual(["bravo", "charlie", "alpha", "delta"]); // null last
    expect(screen.getByTestId("where").textContent).toContain(
      "sort=cpu_pct&dir=desc",
    );
    fireEvent.click(screen.getByRole("button", { name: /CPU %/ }));
    expect(
      screen
        .getByRole("columnheader", { name: /CPU %/ })
        .getAttribute("aria-sort"),
    ).toBe("ascending");
    expect(names()).toEqual(["alpha", "charlie", "bravo", "delta"]);
  });

  it("filters server-side and mirrors them in the URL", async () => {
    setup();
    await screen.findByRole("table");
    fireEvent.change(screen.getByLabelText("Status"), {
      target: { value: "offline" },
    });
    await waitFor(() =>
      expect(list).toHaveBeenLastCalledWith({ status: "offline" }),
    );
    fireEvent.change(screen.getByLabelText("Zone"), { target: { value: "3" } });
    await waitFor(() =>
      expect(list).toHaveBeenLastCalledWith({ zone_id: 3, status: "offline" }),
    );
    fireEvent.change(screen.getByLabelText("Tag"), {
      target: { value: "prod" },
    });
    await waitFor(() =>
      expect(list).toHaveBeenLastCalledWith({
        zone_id: 3,
        tag: "prod",
        status: "offline",
      }),
    );
    fireEvent.click(screen.getByRole("switch", { name: "Only problems" }));
    await waitFor(() =>
      expect(list).toHaveBeenLastCalledWith({
        zone_id: 3,
        tag: "prod",
        status: "offline",
        problems: true,
      }),
    );
    const where = screen.getByTestId("where").textContent!;
    expect(where).toContain("zone=3");
    expect(where).toContain("tag=prod");
    expect(where).toContain("status=offline");
    expect(where).toContain("problems=1");
  });

  it("reads filters from the URL on load and applies counter filters", async () => {
    setup("/fleet?status=offline&problems=1");
    await waitFor(() =>
      expect(list).toHaveBeenCalledWith({ status: "offline", problems: true }),
    );
    await screen.findByRole("table");
    fireEvent.click(screen.getByRole("button", { name: /Problems/ }));
    await waitFor(() =>
      expect(list).toHaveBeenLastCalledWith({ problems: true }),
    );
    expect(
      screen
        .getByRole("button", { name: /Problems/ })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: /Need updates/ }));
    await waitFor(() => expect(names()).toEqual(["charlie"]));
  });

  it("groups by zone with online counts", async () => {
    setup("/fleet?group=zone");
    await screen.findByRole("table");
    const groups = screen
      .getAllByRole("columnheader", { name: /online \// })
      .map((g) => g.textContent);
    expect(groups).toEqual([
      "Rack A2 online / 2",
      "Rack B0 online / 1",
      "No zone1 online / 1",
    ]);
  });

  it("opens the node on row click and Enter; rows without a node are inert", async () => {
    setup();
    await screen.findByRole("table");
    fireEvent.click(screen.getByText("alpha").closest("tr")!);
    expect(screen.getByTestId("where").textContent).toBe("/canvas/2?node=30");
  });

  it("opens on Enter and explains rows that cannot open", async () => {
    setup();
    await screen.findByRole("table");
    const bravo = screen.getByText("bravo").closest("tr")!;
    expect(bravo.getAttribute("tabindex")).toBeNull();
    expect(bravo.getAttribute("title")).toMatch(/not placed on a canvas/i);
    fireEvent.click(bravo);
    expect(screen.getByTestId("where").textContent).toBe("/fleet");
    const charlie = screen.getByText("charlie").closest("tr")!;
    expect(charlie.getAttribute("title")).toContain("disk / 93%");
    fireEvent.keyDown(charlie, { key: "Enter" });
    expect(screen.getByTestId("where").textContent).toBe("/canvas/2?node=32");
  });

  it("shows a skeleton while loading", () => {
    list.mockReturnValue(new Promise(() => {}));
    setup();
    expect(screen.getByText("Loading fleet")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("shows the empty state when there are no agents", async () => {
    list.mockResolvedValue(out([]));
    setup();
    await screen.findByText("No agents yet");
    expect(
      screen.getByRole("link", { name: "Add agent" }).getAttribute("href"),
    ).toBe("/settings#agents");
  });

  it("shows a filtered-empty state with Clear filters", async () => {
    list.mockImplementation((p?: FleetListParams) =>
      Promise.resolve(p?.status ? out([]) : out()),
    );
    setup("/fleet?status=unknown");
    await screen.findByText("No agents match these filters");
    fireEvent.click(
      screen.getAllByRole("button", { name: "Clear filters" })[0],
    );
    await screen.findByRole("table");
    expect(screen.getByTestId("where").textContent).toBe("/fleet");
  });

  it("shows an error with Retry, then stale data with a note on refetch failure", async () => {
    list.mockRejectedValueOnce(new Error("boom"));
    setup();
    await screen.findByText("boom");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByRole("table");
    list.mockRejectedValueOnce(new Error("later"));
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await screen.findByText("Last refresh failed");
    expect(screen.getByRole("table")).toBeTruthy();
  });
});
