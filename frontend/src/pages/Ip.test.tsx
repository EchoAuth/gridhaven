import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import Ip from "./Ip";
import { address, conflict, lease, subnet, vlan } from "../ip/fixtures";
import { mockApi, type Handler } from "../test/mockApi";
import { ReadOnlyContext } from "../auth/readOnly";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const canvases = [{ id: 2, name: "Lab" }];

function setup(entry: string, handler: Handler, readOnly = false) {
  const calls = mockApi((url, init) => {
    const r = handler(url, init);
    if (r) return r;
    if (url === "/api/canvases") return { body: canvases };
    return undefined;
  });
  const out = render(
    <ReadOnlyContext.Provider value={{ readOnly, base: "" }}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/ip" element={<Ip />} />
          <Route path="/ip/subnets/:id" element={<Ip />} />
        </Routes>
      </MemoryRouter>
    </ReadOnlyContext.Provider>,
  );
  return { ...out, calls };
}

const overview =
  (
    o: { subnets?: unknown[]; vlans?: unknown[]; conflicts?: unknown[] } = {},
  ): Handler =>
  (url) => {
    if (url.startsWith("/api/subnets?"))
      return { body: o.subnets ?? [subnet()] };
    if (url.startsWith("/api/vlans?")) return { body: o.vlans ?? [vlan()] };
    if (url.startsWith("/api/ip/conflicts?"))
      return { body: o.conflicts ?? [] };
    return undefined;
  };

describe("IP overview", () => {
  it("shows loading skeleton", () => {
    setup("/ip", overview());
    expect(screen.getAllByRole("status")[0].textContent).toContain("Loading");
  });

  it("shows the empty state", async () => {
    setup("/ip", overview({ subnets: [], vlans: [] }));
    expect(
      await screen.findByText("No subnets or VLANs on this canvas"),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "New subnet" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Import DHCP leases" }),
    ).toBeTruthy();
  });

  it("shows an error with Retry", async () => {
    let fail = true;
    setup("/ip", (url) => {
      if (url.startsWith("/api/subnets?") && fail)
        return { status: 500, body: { detail: "boom" } };
      return overview()(url, {});
    });
    expect((await screen.findByRole("alert")).textContent).toContain("boom");
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("10.0.0.0/24")).toBeTruthy();
  });

  it("renders a subnet row with percent text and a quiet no-conflicts line", async () => {
    setup("/ip", overview());
    const row = (await screen.findByText("10.0.0.0/24")).closest("tr")!;
    expect(within(row).getByText("46%")).toBeTruthy();
    expect(within(row).getByText("116 / 138")).toBeTruthy();
    expect(screen.getByText("No conflicts found")).toBeTruthy();
  });

  it("creates a subnet with canvas_id", async () => {
    const { calls } = setup("/ip", (url, init) => {
      if (init.method === "POST" && url === "/api/subnets")
        return { status: 201, body: subnet({ id: 9 }) };
      return overview()(url, init);
    });
    await screen.findByText("10.0.0.0/24");
    fireEvent.click(screen.getByRole("button", { name: "New subnet" }));
    fireEvent.change(screen.getByLabelText("CIDR"), {
      target: { value: "10.1.0.0/24" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create subnet" }));
    await waitFor(() =>
      expect(
        calls.some((c) => c.method === "POST" && c.url === "/api/subnets"),
      ).toBe(true),
    );
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.body).toMatchObject({ canvas_id: 2, cidr: "10.1.0.0/24" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("shows a 422 detail on the named field", async () => {
    setup("/ip", (url, init) => {
      if (init.method === "POST")
        return {
          status: 422,
          body: { detail: "Gateway is outside the subnet" },
        };
      return overview()(url, init);
    });
    await screen.findByText("10.0.0.0/24");
    fireEvent.click(screen.getByRole("button", { name: "New subnet" }));
    fireEvent.change(screen.getByLabelText("CIDR"), {
      target: { value: "10.1.0.0/24" },
    });
    fireEvent.change(screen.getByLabelText(/^Gateway/), {
      target: { value: "192.168.0.1" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create subnet" }));
    const msg = await screen.findByText("Gateway is outside the subnet");
    expect(screen.getByLabelText(/^Gateway/).getAttribute("aria-invalid")).toBe(
      "true",
    );
    expect(msg.getAttribute("role")).toBe("alert");
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("confirms before deleting a VLAN", async () => {
    const { calls } = setup("/ip", (url, init) => {
      if (init.method === "DELETE") return { status: 204, body: null };
      return overview()(url, init);
    });
    fireEvent.click(
      await screen.findByRole("button", { name: "Delete VLAN 10" }),
    );
    expect(screen.getByRole("dialog").textContent).toContain("unset");
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Delete VLAN" }));
    await waitFor(() =>
      expect(
        calls.some((c) => c.method === "DELETE" && c.url === "/api/vlans/1"),
      ).toBe(true),
    );
  });

  it("lists conflict rows", async () => {
    setup(
      "/ip",
      overview({
        conflicts: [
          conflict(),
          conflict({
            ip: "10.0.0.9",
            kind: "lease_mac_mismatch",
            node_ids: [],
            macs: ["aa:bb"],
          }),
        ],
      }),
    );
    expect(await screen.findByText("Two devices share this IP")).toBeTruthy();
    expect(screen.getByText("Lease MAC differs from device")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Device 10" }).getAttribute("href"),
    ).toBe("/canvas/2?node=10");
  });

  it("opens the import dialog from ?import=1", async () => {
    setup("/ip?import=1", overview());
    expect(
      await screen.findByRole("dialog", { name: "Import DHCP leases" }),
    ).toBeTruthy();
  });

  it("renders read-only without any mutating control", async () => {
    setup(
      "/ip?import=1&new=subnet",
      overview({ conflicts: [conflict()] }),
      true,
    );
    await screen.findByText("10.0.0.0/24");
    expect(screen.queryByRole("dialog")).toBeNull();
    for (const name of [
      /New subnet/,
      /New VLAN/,
      /Import DHCP/,
      /^Edit/,
      /^Delete/,
    ]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
    expect(screen.getByText("Two devices share this IP")).toBeTruthy();
  });
});

describe("Subnet detail", () => {
  const detail =
    (
      addresses = [
        address({
          ip: "10.0.0.10",
          node_label: "web-02",
          node_id: 11,
          node_type: "server",
        }),
        address({ ip: "10.0.0.9", conflict: true }),
        address({
          ip: "10.0.0.2",
          node_id: null,
          node_label: null,
          node_type: null,
          lease_hostname: "laptop",
          lease_source: "dhcp",
          lease_expires_at: null,
          in_dhcp_range: true,
        }),
      ],
    ): Handler =>
    (url) => {
      if (url === "/api/subnets/1") return { body: subnet() };
      if (url === "/api/subnets/1/addresses") return { body: addresses };
      if (url.startsWith("/api/ip/conflicts?"))
        return { body: [conflict({ ip: "10.0.0.9" })] };
      if (url.startsWith("/api/ip/leases?")) return { body: [lease()] };
      return undefined;
    };

  it("sorts addresses numerically and filters to conflicts", async () => {
    setup("/ip/subnets/1", detail());
    await screen.findByText("web-02");
    const ips = () =>
      within(screen.getByRole("region", { name: "Address table" }))
        .getAllByRole("row")
        .slice(1)
        .map((r) => r.querySelector("td")!.textContent);
    expect(ips().slice(0, 3)).toEqual(["10.0.0.2", "10.0.0.9", "10.0.0.10"]);
    expect(
      screen.getAllByText("Two devices share this IP").length,
    ).toBeGreaterThan(0);
    fireEvent.click(screen.getByLabelText("Conflicts only"));
    expect(ips()[0]).toBe("10.0.0.9");
    expect(screen.queryByText("web-02")).toBeNull();
    expect(
      screen.getByRole("link", { name: "nas-01" }).getAttribute("href"),
    ).toBe("/canvas/2?node=10");
  });

  it("shows the empty address state and the leases list", async () => {
    setup("/ip/subnets/1", detail([]));
    expect(await screen.findByText("No addresses in use yet")).toBeTruthy();
    expect(await screen.findByText("laptop")).toBeTruthy();
  });

  it("confirms before deleting a lease", async () => {
    const { calls } = setup("/ip/subnets/1", (url, init) =>
      init.method === "DELETE"
        ? { status: 204, body: null }
        : detail()(url, init),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Delete lease 10.0.0.120" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete lease" }));
    await waitFor(() =>
      expect(
        calls.some(
          (c) => c.method === "DELETE" && c.url === "/api/ip/leases/7",
        ),
      ).toBe(true),
    );
  });

  it("shows Subnet not found on 404", async () => {
    setup("/ip/subnets/1", (url) =>
      url === "/api/subnets/1"
        ? { status: 404, body: { detail: "nope" } }
        : undefined,
    );
    expect(
      await screen.findByRole("heading", { name: "Subnet not found" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Back to IP addresses" }),
    ).toBeTruthy();
  });
});
