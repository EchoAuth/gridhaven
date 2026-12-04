import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  api,
  eventsUrl,
  getNodeSpecs,
  hardwareCsvUrl,
  listHardware,
  putNodeSpecs,
  onUnauthorized,
  request,
  setShareKey,
} from "./client";

function respond(status: number, body?: unknown) {
  return vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    statusText: "",
    json: () => Promise.resolve(body),
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  setShareKey(null);
  onUnauthorized(null);
});

describe("request", () => {
  it("resolves undefined on 204", async () => {
    vi.stubGlobal("fetch", respond(204));
    await expect(api.canvases.remove(1)).resolves.toBeUndefined();
  });

  it("throws ApiError with the server detail on 404", async () => {
    vi.stubGlobal("fetch", respond(404, { detail: "Canvas not found" }));
    const err = await request("GET", "/canvases/9").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(404);
    expect((err as ApiError).message).toBe("Canvas not found");
  });

  it("names the field for 422 array details", async () => {
    vi.stubGlobal(
      "fetch",
      respond(422, {
        detail: [
          {
            loc: ["body", "name"],
            msg: "String should have at least 1 character",
          },
        ],
      }),
    );
    const err = (await api.canvases
      .create({ name: "" })
      .catch((e: unknown) => e)) as ApiError;
    expect(err.status).toBe(422);
    expect(err.message).toContain("name");
  });

  it("sends a JSON body with a content-type header", async () => {
    const fetchMock = respond(201, { id: 1 });
    vi.stubGlobal("fetch", fetchMock);
    await api.canvases.create({ name: "Lab" });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/canvases");
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("same-origin");
    expect(init.body).toBe(JSON.stringify({ name: "Lab" }));
    expect((init.headers as Record<string, string>)["Content-Type"]).toBe(
      "application/json",
    );
  });

  it("builds nested paths", async () => {
    const fetchMock = respond(200, []);
    vi.stubGlobal("fetch", fetchMock);
    await api.nodes.list(3);
    await api.links.update(4, { label: "x" });
    expect(fetchMock.mock.calls[0][0]).toBe("/api/canvases/3/nodes");
    expect(fetchMock.mock.calls[1][0]).toBe("/api/links/4");
  });
});

describe("api.checks", () => {
  it("requests results with a limit", async () => {
    const f = respond(200, []);
    vi.stubGlobal("fetch", f);
    await api.checks.results(5, 20);
    expect(f.mock.calls[0][0]).toBe("/api/checks/5/results?limit=20");
  });
});

describe("api.pages revisions", () => {
  it("lists and reads revisions", async () => {
    const f = respond(200, []);
    vi.stubGlobal("fetch", f);
    await api.pages.revisions(4);
    await api.pages.revision(4, 2);
    expect(f.mock.calls[0][0]).toBe("/api/pages/4/revisions");
    expect(f.mock.calls[0][1].method).toBe("GET");
    expect(f.mock.calls[1][0]).toBe("/api/pages/4/revisions/2");
  });

  it("restores with base_rev in a POST body", async () => {
    const f = respond(200, {});
    vi.stubGlobal("fetch", f);
    await api.pages.restore(4, 2, 5);
    expect(f.mock.calls[0][0]).toBe("/api/pages/4/revisions/2/restore");
    expect(f.mock.calls[0][1].method).toBe("POST");
    expect(JSON.parse(f.mock.calls[0][1].body)).toEqual({ base_rev: 5 });
  });
});

describe("api.discovery", () => {
  it("lists hosts with status and job_id query", async () => {
    const f = respond(200, []);
    vi.stubGlobal("fetch", f);
    await api.discovery.hosts.list({ status: "pending", job_id: 3 });
    expect(f.mock.calls[0][0]).toBe(
      "/api/discovery/hosts?status=pending&job_id=3",
    );
  });

  it("lists hosts without a query", async () => {
    const f = respond(200, []);
    vi.stubGlobal("fetch", f);
    await api.discovery.hosts.list();
    expect(f.mock.calls[0][0]).toBe("/api/discovery/hosts");
  });

  it("POSTs the bulk body", async () => {
    const f = respond(200, { accepted: [1, 2], ignored: [], skipped: [] });
    vi.stubGlobal("fetch", f);
    await api.discovery.hosts.bulk({
      ids: [1, 2],
      action: "accept",
      canvas_id: 4,
    });
    const [url, init] = f.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/discovery/hosts/bulk");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({
      ids: [1, 2],
      action: "accept",
      canvas_id: 4,
    });
  });
});

describe("api.imports.run", () => {
  const body = { canvas_id: 1, format: "csv" as const, content: "label\nx" };

  it("throws ApiError with the detail on a 422 parse error", async () => {
    vi.stubGlobal("fetch", respond(422, { detail: "Missing header: label" }));
    const err = await api.imports.run(body).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).message).toBe("Missing header: label");
  });

  it("resolves the report when a 422 body is an import report", async () => {
    const report = {
      dry_run: false,
      committed: false,
      summary: { create: 0, update: 0, skip: 0, error: 1, links: 0, zones: 0 },
      rows: [
        {
          row: 2,
          label: "x",
          action: "error",
          node_id: null,
          errors: ["bad ip"],
          changes: {},
        },
      ],
      links: [],
      warnings: [],
    };
    vi.stubGlobal("fetch", respond(422, report));
    await expect(api.imports.run({ ...body, dry_run: false })).resolves.toEqual(
      report,
    );
  });
});

describe("pages search and forNode", () => {
  it("encodes the search query", async () => {
    const f = respond(200, []);
    vi.stubGlobal("fetch", f);
    await api.pages.search("a b&c", 5);
    expect(f.mock.calls[0][0]).toBe("/api/search?q=a%20b%26c&limit=5");
  });

  it("fetches the page for a node", async () => {
    const f = respond(200, { id: 1 });
    vi.stubGlobal("fetch", f);
    await api.pages.forNode(7);
    expect(f.mock.calls[0][0]).toBe("/api/nodes/7/page");
  });
});

describe("auth", () => {
  it("calls the auth endpoints", async () => {
    const f = respond(200, {
      setup_required: false,
      authenticated: true,
      username: "a",
      share: false,
    });
    vi.stubGlobal("fetch", f);
    await api.auth.status();
    await api.auth.login({ username: "a", password: "pw" });
    await api.auth.setup({ username: "a", password: "pw" });
    await api.auth.logout();
    const calls = f.mock.calls as [string, RequestInit][];
    expect(calls.map((c) => `${c[1].method} ${c[0]}`)).toEqual([
      "GET /api/auth/status",
      "POST /api/auth/login",
      "POST /api/auth/setup",
      "POST /api/auth/logout",
    ]);
  });

  it("calls the unauthorized handler on a 401 outside /auth, then still throws", async () => {
    const cb = vi.fn();
    onUnauthorized(cb);
    vi.stubGlobal("fetch", respond(401, { detail: "Not authenticated" }));
    const err = await api.canvases.list().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(401);
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it("ignores a 401 from /auth paths", async () => {
    const cb = vi.fn();
    onUnauthorized(cb);
    vi.stubGlobal("fetch", respond(401, { detail: "Invalid credentials" }));
    await expect(
      api.auth.login({ username: "a", password: "b" }),
    ).rejects.toBeInstanceOf(ApiError);
    expect(cb).not.toHaveBeenCalled();
  });
});

describe("share key", () => {
  it("sends X-Share-Key on every request while set", async () => {
    const f = respond(200, []);
    vi.stubGlobal("fetch", f);
    setShareKey("k 1");
    await api.canvases.list();
    await api.canvases.create({ name: "x" });
    const calls = f.mock.calls as [string, RequestInit][];
    for (const [, init] of calls) {
      expect((init.headers as Record<string, string>)["X-Share-Key"]).toBe(
        "k 1",
      );
    }
    expect(
      (calls[1][1].headers as Record<string, string>)["Content-Type"],
    ).toBe("application/json");
    expect(eventsUrl()).toBe("/api/events?share=k%201");
    setShareKey(null);
    await api.canvases.list();
    expect(
      (f.mock.calls[2][1].headers as Record<string, string>)["X-Share-Key"],
    ).toBeUndefined();
    expect(eventsUrl()).toBe("/api/events");
  });
});

describe("system, tokens and share", () => {
  async function call(status: number, fn: () => Promise<unknown>) {
    const fetchMock = respond(status, {});
    vi.stubGlobal("fetch", fetchMock);
    await fn();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    return { url, method: init.method, body: init.body };
  }

  it("reads system info", async () => {
    expect(await call(200, () => api.system.get())).toMatchObject({
      url: "/api/system",
      method: "GET",
    });
  });

  it("lists, creates and revokes tokens", async () => {
    expect(await call(200, () => api.tokens.list())).toMatchObject({
      url: "/api/tokens",
      method: "GET",
    });
    const created = await call(201, () => api.tokens.create("ci"));
    expect(created).toMatchObject({ url: "/api/tokens", method: "POST" });
    expect(JSON.parse(created.body as string)).toEqual({ name: "ci" });
    expect(await call(204, () => api.tokens.revoke(3))).toMatchObject({
      url: "/api/tokens/3",
      method: "DELETE",
    });
  });

  it("calls the agent and enrolment key endpoints", async () => {
    expect(await call(200, () => api.agentTokens.list())).toMatchObject({ url: "/api/agent-tokens", method: "GET" });
    const made = await call(201, () => api.agentTokens.create({ name: "vps", canvas_id: 2, tags: ["a"] }));
    expect(made).toMatchObject({ url: "/api/agent-tokens", method: "POST" });
    expect(JSON.parse(made.body as string)).toEqual({ name: "vps", canvas_id: 2, tags: ["a"] });
    expect(await call(204, () => api.agentTokens.revoke(4))).toMatchObject({ url: "/api/agent-tokens/4", method: "DELETE" });
    expect(await call(200, () => api.agentTokens.rotate(4))).toMatchObject({ url: "/api/agent-tokens/4/rotate", method: "POST" });
    const ren = await call(200, () => api.agents.rename(7, "web"));
    expect(ren).toMatchObject({ url: "/api/agents/7", method: "PATCH" });
    expect(JSON.parse(ren.body as string)).toEqual({ name: "web" });
    expect(
      await call(200, () => api.fleet.list({ zone_id: 3, tag: "web", status: "warn", problems: true })),
    ).toMatchObject({ url: "/api/fleet?zone_id=3&tag=web&status=warn&problems=true", method: "GET" });
    expect(await call(200, () => api.fleet.list())).toMatchObject({ url: "/api/fleet" });
    expect(await call(200, () => api.enrolmentKeys.list())).toMatchObject({ url: "/api/enrolment-keys", method: "GET" });
    const key = await call(201, () => api.enrolmentKeys.create({ name: "fleet", tags: [], max_uses: 5 }));
    expect(key).toMatchObject({ url: "/api/enrolment-keys", method: "POST" });
    expect(JSON.parse(key.body as string)).toEqual({ name: "fleet", tags: [], max_uses: 5 });
    expect(await call(204, () => api.enrolmentKeys.revoke(9))).toMatchObject({ url: "/api/enrolment-keys/9", method: "DELETE" });
  });

  it("calls the node specs and hardware endpoints", async () => {
    expect(await call(200, () => getNodeSpecs(5))).toMatchObject({ url: "/api/nodes/5/specs", method: "GET" });
    const put = await call(200, () => putNodeSpecs(5, { cpu_cores: 6, cpu_model: null }));
    expect(put).toMatchObject({ url: "/api/nodes/5/specs", method: "PUT" });
    expect(JSON.parse(put.body as string)).toEqual({ cpu_cores: 6, cpu_model: null });
    expect(await call(200, () => listHardware())).toMatchObject({ url: "/api/hardware", method: "GET" });
    expect(
      await call(200, () => listHardware({ zone_id: 2, tag: "prod", sort: "ram", dir: "desc" })),
    ).toMatchObject({ url: "/api/hardware?zone_id=2&tag=prod&sort=ram&dir=desc" });
    expect(hardwareCsvUrl()).toBe("/api/hardware.csv");
    expect(hardwareCsvUrl({ sort: "cores" })).toBe("/api/hardware.csv?sort=cores");
    setShareKey("ghs_x");
    expect(hardwareCsvUrl({ tag: "a" })).toBe("/api/hardware.csv?tag=a&share=ghs_x");
    expect(hardwareCsvUrl()).toBe("/api/hardware.csv?share=ghs_x");
  });

  it("gets, enables and disables the share link", async () => {
    expect(await call(200, () => api.share.get())).toMatchObject({
      url: "/api/share",
      method: "GET",
    });
    expect(await call(201, () => api.share.enable())).toMatchObject({
      url: "/api/share",
      method: "POST",
    });
    expect(await call(204, () => api.share.disable())).toMatchObject({
      url: "/api/share",
      method: "DELETE",
    });
  });

  it("ingests observations and lists unresolved neighbours", async () => {
    const batch = {
      source: "lldp" as const,
      replace: true,
      items: [{ port: "Gi1/0/3", name: "core" }],
    };
    const post = await call(200, () => api.ingestObservations(4, batch));
    expect(post).toMatchObject({
      url: "/api/nodes/4/ports/observations",
      method: "POST",
    });
    expect(JSON.parse(post.body as string)).toEqual(batch);
    expect(await call(200, () => api.unresolvedNeighbours(2))).toMatchObject({
      url: "/api/canvases/2/neighbours/unresolved",
      method: "GET",
    });
  });

  it("calls the neighbour resolve endpoint", async () => {
    expect(await call(200, () => api.resolveNeighbours(2))).toMatchObject({
      url: "/api/canvases/2/neighbours/resolve",
      method: "POST",
    });
  });

  it("calls the snmp endpoints", async () => {
    const put = await call(200, () =>
      api.putSnmp(4, { version: "2c", community: "x" }),
    );
    expect(put).toMatchObject({ url: "/api/nodes/4/snmp", method: "PUT" });
    expect(JSON.parse(put.body as string)).toEqual({
      version: "2c",
      community: "x",
    });
    expect(await call(200, () => api.getSnmp(4))).toMatchObject({
      url: "/api/nodes/4/snmp",
      method: "GET",
    });
    expect(await call(200, () => api.testSnmp(4))).toMatchObject({
      url: "/api/nodes/4/snmp/test",
      method: "POST",
    });
    expect(await call(200, () => api.pollSnmp(4))).toMatchObject({
      url: "/api/nodes/4/snmp/poll",
      method: "POST",
    });
    expect(await call(204, () => api.deleteSnmp(4))).toMatchObject({
      url: "/api/nodes/4/snmp",
      method: "DELETE",
    });
  });
});

describe("device models", () => {
  async function call(status: number, fn: () => Promise<unknown>) {
    const fetchMock = respond(status, {});
    vi.stubGlobal("fetch", fetchMock);
    await fn();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    return { url, method: init.method, body: init.body };
  }
  const body = {
    slug: "my-box",
    vendor: "Acme",
    name: "Box",
    kind: "switch" as const,
    height_u: 1,
    groups: [{ id: "lan", type: "rj45" as const, count: 4 }],
  };

  it("lists with filters", async () => {
    expect(await call(200, () => api.models.list())).toMatchObject({
      url: "/api/models",
      method: "GET",
    });
    const r = await call(200, () =>
      api.models.list({ kind: "nas", q: "syn ology" }),
    );
    expect(r.url).toBe("/api/models?kind=nas&q=syn+ology");
    const f = await call(200, () =>
      api.models.list({ vendor: "Dell", family: "OptiPlex Micro", form_factor: "micro", ram_min_gb: 32, bay_25: true, nic_min_mbps: 2500 }),
    );
    expect(f.url).toBe(
      "/api/models?vendor=Dell&family=OptiPlex+Micro&form_factor=micro&ram_min_gb=32&bay_25=true&nic_min_mbps=2500",
    );
    expect((await call(200, () => api.models.facets())).url).toBe("/api/models/facets");
  });

  it("reads, creates, updates, deletes and clones", async () => {
    expect(await call(200, () => api.models.get("my-box"))).toMatchObject({
      url: "/api/models/my-box",
      method: "GET",
    });
    const created = await call(201, () => api.models.create(body));
    expect(created).toMatchObject({ url: "/api/models", method: "POST" });
    expect(JSON.parse(created.body as string)).toEqual(body);
    expect(
      await call(200, () => api.models.update("my-box", body)),
    ).toMatchObject({
      url: "/api/models/my-box",
      method: "PUT",
    });
    expect(await call(204, () => api.models.remove("my-box"))).toMatchObject({
      url: "/api/models/my-box",
      method: "DELETE",
    });
    const cloned = await call(201, () =>
      api.models.clone("my-box", { slug: "copy-box", name: "Copy" }),
    );
    expect(cloned).toMatchObject({
      url: "/api/models/my-box/clone",
      method: "POST",
    });
    expect(JSON.parse(cloned.body as string)).toEqual({
      slug: "copy-box",
      name: "Copy",
    });
  });

  it("exports YAML as text and imports with the overwrite flag", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response("slug: my-box\n", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await api.models.exportYaml("my-box")).toBe("slug: my-box\n");
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/models/my-box/yaml");
    expect(init.method).toBe("GET");

    const imp = await call(201, () =>
      api.models.importYaml({ yaml: "slug: x" }),
    );
    expect(imp).toMatchObject({ url: "/api/models/import", method: "POST" });
    expect(JSON.parse(imp.body as string)).toEqual({
      yaml: "slug: x",
      overwrite: false,
    });
    const over = await call(200, () =>
      api.models.importYaml({ yaml: "slug: x", overwrite: true }),
    );
    expect(JSON.parse(over.body as string)).toEqual({
      yaml: "slug: x",
      overwrite: true,
    });
  });

  it("surfaces a text request failure as ApiError", async () => {
    vi.stubGlobal(
      "fetch",
      respond(404, { detail: "Device model 'x' not found" }),
    );
    await expect(api.models.exportYaml("x")).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe("ports", () => {
  async function call(status: number, fn: () => Promise<unknown>) {
    const fetchMock = respond(status, {});
    vi.stubGlobal("fetch", fetchMock);
    await fn();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    return { url, method: init.method, body: init.body };
  }

  it("lists, puts and deletes", async () => {
    expect(await call(200, () => api.listPorts(4))).toMatchObject({
      url: "/api/nodes/4/ports",
      method: "GET",
    });
    const put = await call(200, () =>
      api.putPort(4, "lan", 3, { state: "up", vlan_id: 10 }),
    );
    expect(put).toMatchObject({
      url: "/api/nodes/4/ports/lan/3",
      method: "PUT",
    });
    expect(JSON.parse(put.body as string)).toEqual({
      state: "up",
      vlan_id: 10,
    });
    expect(
      await call(204, () => api.deletePort(4, "sfp-plus", 25)),
    ).toMatchObject({
      url: "/api/nodes/4/ports/sfp-plus/25",
      method: "DELETE",
    });
  });
});

describe("api.services.list", () => {
  it("requests /services with no query by default", async () => {
    const f = respond(200, []);
    vi.stubGlobal("fetch", f);
    await api.services.list();
    expect(f.mock.calls[0][0]).toBe("/api/services");
  });

  it("builds the query string from the filters and skips blanks", async () => {
    const f = respond(200, []);
    vi.stubGlobal("fetch", f);
    await api.services.list({
      canvas_id: 3,
      state: "down",
      kind: "tcp",
      q: " web 1 ",
    });
    expect(f.mock.calls[0][0]).toBe(
      "/api/services?canvas_id=3&state=down&kind=tcp&q=web+1",
    );
    await api.services.list({ q: "   " });
    expect(f.mock.calls[1][0]).toBe("/api/services");
  });
});

describe("api.health", () => {
  it("lists with no query by default and builds filters", async () => {
    const f = respond(200, []);
    vi.stubGlobal("fetch", f);
    await api.health.list();
    await api.health.list({
      canvas_id: 2,
      node_id: 5,
      kind: "cert",
      problems: true,
    });
    await api.health.list({ problems: false });
    expect(f.mock.calls[0][0]).toBe("/api/health-items");
    expect(f.mock.calls[1][0]).toBe(
      "/api/health-items?canvas_id=2&node_id=5&kind=cert&problems=1",
    );
    expect(f.mock.calls[2][0]).toBe("/api/health-items");
  });

  it("requests the summary", async () => {
    const f = respond(200, []);
    vi.stubGlobal("fetch", f);
    await api.health.summary();
    await api.health.summary({ canvas_id: 1, problems: true });
    expect(f.mock.calls[0][0]).toBe("/api/health-items/summary");
    expect(f.mock.calls[1][0]).toBe(
      "/api/health-items/summary?canvas_id=1&problems=1",
    );
  });

  it("creates, updates, removes and ingests", async () => {
    const f = respond(200, {});
    vi.stubGlobal("fetch", f);
    await api.health.create({
      node_id: 3,
      kind: "psu",
      name: "PSU 1",
      data: { status: "ok" },
    });
    await api.health.update(9, { name: "PSU 2" });
    await api.health.remove(9);
    await api.health.ingest(3, {
      source: "agent",
      items: [{ kind: "psu", name: "PSU 1", data: { status: "ok" } }],
    });
    const calls = f.mock.calls.map((c) => [c[0], c[1]?.method]);
    expect(calls).toEqual([
      ["/api/health-items", "POST"],
      ["/api/health-items/9", "PATCH"],
      ["/api/health-items/9", "DELETE"],
      ["/api/nodes/3/health/observations", "POST"],
    ]);
    expect(JSON.parse(f.mock.calls[3][1]?.body as string).source).toBe("agent");
  });
});

describe("api.alerts", () => {
  it("lists alerts with optional filters and reads summary and detail", async () => {
    const f = respond(200, []);
    vi.stubGlobal("fetch", f);
    await api.alerts.list();
    await api.alerts.list({ state: "all", limit: 20 });
    await api.alerts.summary();
    await api.alerts.get(4);
    expect(f.mock.calls.map((c) => c[0])).toEqual([
      "/api/alerts",
      "/api/alerts?state=all&limit=20",
      "/api/alerts/summary",
      "/api/alerts/4",
    ]);
  });

  it("manages targets and sends a test", async () => {
    const f = respond(200, {});
    vi.stubGlobal("fetch", f);
    await api.alerts.targets.list();
    await api.alerts.targets.create({
      name: "ops",
      kind: "webhook",
      secret: { url: "https://x.example/h" },
    });
    await api.alerts.targets.update(2, { enabled: false });
    await api.alerts.targets.test(2);
    await api.alerts.targets.remove(2);
    const calls = f.mock.calls.map((c) => [c[0], c[1]?.method]);
    expect(calls).toEqual([
      ["/api/alert-targets", "GET"],
      ["/api/alert-targets", "POST"],
      ["/api/alert-targets/2", "PATCH"],
      ["/api/alert-targets/2/test", "POST"],
      ["/api/alert-targets/2", "DELETE"],
    ]);
    expect(JSON.parse(f.mock.calls[1][1]?.body as string).secret.url).toBe(
      "https://x.example/h",
    );
    expect(JSON.parse(f.mock.calls[2][1]?.body as string)).toEqual({
      enabled: false,
    });
  });

  it("creates a telegram target and sends a per-service test", async () => {
    const f = respond(200, []);
    vi.stubGlobal("fetch", f);
    await api.alerts.targets.create({
      name: "phone",
      kind: "telegram",
      config: { chat_id: "42" },
      secret: { token: "t" },
    });
    await api.checks.alertTest(7);
    expect(JSON.parse(f.mock.calls[0][1]?.body as string).secret).toEqual({
      token: "t",
    });
    expect([f.mock.calls[1][0], f.mock.calls[1][1]?.method]).toEqual([
      "/api/checks/7/alert-test",
      "POST",
    ]);
  });

  it("manages rules, bulk switch, master switch and the YAML export", async () => {
    const f = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: "",
      json: () => Promise.resolve({}),
      text: () => Promise.resolve("master_enabled: true\n"),
    });
    vi.stubGlobal("fetch", f);
    await api.alerts.rules.list();
    await api.alerts.rules.create({ name: "all", scope: "everything" });
    await api.alerts.rules.update(3, { enabled: false });
    await api.alerts.rules.remove(3);
    await api.alerts.bulk({ enabled: true, zone_id: 2 });
    await api.alerts.master.get();
    await api.alerts.master.set(false);
    expect(await api.alerts.exportYaml()).toBe("master_enabled: true\n");
    const calls = f.mock.calls.map((c) => [c[0], c[1]?.method]);
    expect(calls).toEqual([
      ["/api/alert-rules", "GET"],
      ["/api/alert-rules", "POST"],
      ["/api/alert-rules/3", "PATCH"],
      ["/api/alert-rules/3", "DELETE"],
      ["/api/checks/alert-switch", "POST"],
      ["/api/alerts/master", "GET"],
      ["/api/alerts/master", "PUT"],
      ["/api/alerts/export.yaml", "GET"],
    ]);
    expect(JSON.parse(f.mock.calls[4][1]?.body as string)).toEqual({
      enabled: true,
      zone_id: 2,
    });
    expect(JSON.parse(f.mock.calls[6][1]?.body as string)).toEqual({
      enabled: false,
    });
  });
});

describe("racks", () => {
  it("calls the rack and mount endpoints", async () => {
    const f = respond(200, []);
    vi.stubGlobal("fetch", f);
    await api.listRacks(4);
    await api.getRack(2);
    await api.createRack({ canvas_id: 4, name: "R1", height_u: 12 });
    await api.updateRack(2, { notes: "x" });
    await api.mountRackUnit(2, { node_id: 9, position_u: 3 });
    await api.updateRackUnit(2, 5, { position_u: 7 });
    await api.unmountRackUnit(2, 5);
    await api.deleteRack(2);
    const calls = f.mock.calls.map((c) => [c[0], c[1]?.method]);
    expect(calls).toEqual([
      ["/api/racks?canvas_id=4", "GET"],
      ["/api/racks/2", "GET"],
      ["/api/racks", "POST"],
      ["/api/racks/2", "PATCH"],
      ["/api/racks/2/units", "POST"],
      ["/api/racks/2/units/5", "PATCH"],
      ["/api/racks/2/units/5", "DELETE"],
      ["/api/racks/2", "DELETE"],
    ]);
    expect(JSON.parse(f.mock.calls[4][1]?.body as string)).toEqual({
      node_id: 9,
      position_u: 3,
    });
  });
});

describe("floor plans", () => {
  it("calls the plan and pin endpoints", async () => {
    const f = respond(200, []);
    vi.stubGlobal("fetch", f);
    await api.listFloorPlans(4);
    await api.getFloorPlan(2);
    await api.createFloorPlan({ canvas_id: 4, name: "Ground" });
    await api.updateFloorPlan(2, { notes: "x" });
    await api.deleteFloorPlanImage(2);
    await api.createFloorPin(2, { node_id: 9, x: 0.5, y: 0.25 });
    await api.updateFloorPin(7, { x: 0.1 });
    await api.deleteFloorPin(7);
    await api.deleteFloorPlan(2);
    const calls = f.mock.calls.map((c) => [c[0], c[1]?.method]);
    expect(calls).toEqual([
      ["/api/floor-plans?canvas_id=4", "GET"],
      ["/api/floor-plans/2", "GET"],
      ["/api/floor-plans", "POST"],
      ["/api/floor-plans/2", "PATCH"],
      ["/api/floor-plans/2/image", "DELETE"],
      ["/api/floor-plans/2/pins", "POST"],
      ["/api/floor-pins/7", "PATCH"],
      ["/api/floor-pins/7", "DELETE"],
      ["/api/floor-plans/2", "DELETE"],
    ]);
    expect(JSON.parse(f.mock.calls[5][1]?.body as string)).toEqual({
      node_id: 9,
      x: 0.5,
      y: 0.25,
    });
  });

  it("uploads the raw blob with its own content type", async () => {
    const f = respond(200, { id: 2 });
    vi.stubGlobal("fetch", f);
    const blob = new Blob(["<svg/>"], { type: "image/svg+xml" });
    await api.uploadFloorPlanImage(2, blob);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("/api/floor-plans/2/image");
    expect(init?.method).toBe("PUT");
    expect(init?.body).toBe(blob);
    expect((init?.headers as Record<string, string>)["Content-Type"]).toBe(
      "image/svg+xml",
    );
  });

  it("builds the image url, adding the share key when set", () => {
    const plan = { image_url: "/api/floor-plans/2/image?v=5" };
    expect(api.floorPlanImageUrl(plan)).toBe("/api/floor-plans/2/image?v=5");
    expect(api.floorPlanImageUrl({ image_url: null })).toBeNull();
    setShareKey("ghs_a b");
    expect(api.floorPlanImageUrl(plan)).toBe(
      "/api/floor-plans/2/image?v=5&share=ghs_a%20b",
    );
  });
});

describe("media", () => {
  it("uploads the raw file with its mime and query params", async () => {
    const f = respond(201, { id: 1 });
    vi.stubGlobal("fetch", f);
    const file = new File(["%PDF-1.4"], "man ual.pdf", {
      type: "application/pdf",
    });
    await api.uploadMedia(7, file, "User guide");
    const [url, init] = f.mock.calls[0];
    expect(url).toBe(
      "/api/media?node_id=7&filename=man+ual.pdf&title=User+guide",
    );
    expect(init?.method).toBe("POST");
    expect(init?.body).toBe(file);
    expect((init?.headers as Record<string, string>)["Content-Type"]).toBe(
      "application/pdf",
    );
  });

  it("omits title when not given", async () => {
    const f = respond(201, { id: 1 });
    vi.stubGlobal("fetch", f);
    await api.uploadMedia(2, new File(["x"], "a.png", { type: "image/png" }));
    expect(f.mock.calls[0][0]).toBe("/api/media?node_id=2&filename=a.png");
  });

  it("builds the list query and calls the other endpoints", async () => {
    const f = respond(200, []);
    vi.stubGlobal("fetch", f);
    await api.listMedia();
    await api.listMedia({ node_id: 3, kind: "photo" });
    await api.listMedia({ kind: "manual" });
    await api.getMedia(4);
    await api.updateMedia(4, { title: "x" });
    await api.mediaSummary();
    expect(f.mock.calls.map((c) => c[0])).toEqual([
      "/api/media",
      "/api/media?node_id=3&kind=photo",
      "/api/media?kind=manual",
      "/api/media/4",
      "/api/media/4",
      "/api/media/summary",
    ]);
    expect(f.mock.calls[4][1]?.method).toBe("PATCH");
    expect(f.mock.calls[4][1]?.body).toBe(JSON.stringify({ title: "x" }));
  });

  it("deletes and builds the file url with the share key", async () => {
    const f = respond(204, undefined);
    vi.stubGlobal("fetch", f);
    await api.deleteMedia(5);
    expect(f.mock.calls[0][0]).toBe("/api/media/5");
    expect(f.mock.calls[0][1]?.method).toBe("DELETE");
    const m = { url: "/api/media/5/file" };
    expect(api.mediaFileUrl(m)).toBe("/api/media/5/file");
    setShareKey("ghs_a b");
    expect(api.mediaFileUrl(m)).toBe("/api/media/5/file?share=ghs_a%20b");
  });
});

describe("ip addresses", () => {
  it("calls the vlan, subnet, lease and conflict endpoints", async () => {
    const f = respond(200, []);
    vi.stubGlobal("fetch", f);
    await api.listVlans(4);
    await api.createVlan({ canvas_id: 4, vid: 20, name: "servers" });
    await api.updateVlan(3, { name: "x" });
    await api.deleteVlan(3);
    await api.listSubnets(4);
    await api.getSubnet(6);
    await api.createSubnet({ canvas_id: 4, cidr: "10.0.0.0/24", vlan_id: 3 });
    await api.updateSubnet(6, { gateway: "10.0.0.1" });
    await api.deleteSubnet(6);
    await api.listSubnetAddresses(6);
    await api.listIpConflicts(4);
    await api.listLeases(4);
    await api.listLeases(4, 6);
    await api.deleteLease(8);
    await api.importLeases({
      canvas_id: 4,
      format: "csv",
      content: "ip,mac,hostname",
      dry_run: true,
    });
    const calls = f.mock.calls.map((c) => [c[0], c[1]?.method]);
    expect(calls).toEqual([
      ["/api/vlans?canvas_id=4", "GET"],
      ["/api/vlans", "POST"],
      ["/api/vlans/3", "PATCH"],
      ["/api/vlans/3", "DELETE"],
      ["/api/subnets?canvas_id=4", "GET"],
      ["/api/subnets/6", "GET"],
      ["/api/subnets", "POST"],
      ["/api/subnets/6", "PATCH"],
      ["/api/subnets/6", "DELETE"],
      ["/api/subnets/6/addresses", "GET"],
      ["/api/ip/conflicts?canvas_id=4", "GET"],
      ["/api/ip/leases?canvas_id=4", "GET"],
      ["/api/ip/leases?canvas_id=4&subnet_id=6", "GET"],
      ["/api/ip/leases/8", "DELETE"],
      ["/api/ip/leases/import", "POST"],
    ]);
    expect(JSON.parse(f.mock.calls[14][1]?.body as string)).toMatchObject({
      dry_run: true,
    });
  });
});

describe("domains and exposure", () => {
  it("calls the domain, dns record and exposure endpoints", async () => {
    const f = respond(200, []);
    vi.stubGlobal("fetch", f);
    await api.listDomains(4);
    await api.getDomain(2);
    await api.createDomain({ canvas_id: 4, name: "example.home" });
    await api.updateDomain(2, { auto_renew: true });
    await api.deleteDomain(2);
    await api.listDnsRecords(2);
    await api.createDnsRecord(2, { name: "nas", type: "A", value: "10.0.0.2" });
    await api.updateDnsRecord(5, { ttl: 300 });
    await api.deleteDnsRecord(5);
    await api.listExposures(4);
    await api.listExposures(4, true);
    await api.createExposure({
      canvas_id: 4,
      kind: "port_forward",
      external_port: 22,
    });
    await api.updateExposure(7, { intended: true });
    await api.deleteExposure(7);
    await api.importTunnelIngress({
      canvas_id: 4,
      content: "ingress: []",
      dry_run: true,
    });
    await api.exposuresFromChecks(4);
    const calls = f.mock.calls.map((c) => [c[0], c[1]?.method]);
    expect(calls).toEqual([
      ["/api/domains?canvas_id=4", "GET"],
      ["/api/domains/2", "GET"],
      ["/api/domains", "POST"],
      ["/api/domains/2", "PATCH"],
      ["/api/domains/2", "DELETE"],
      ["/api/domains/2/records", "GET"],
      ["/api/domains/2/records", "POST"],
      ["/api/dns-records/5", "PATCH"],
      ["/api/dns-records/5", "DELETE"],
      ["/api/exposures?canvas_id=4", "GET"],
      ["/api/exposures?canvas_id=4&unintended_only=true", "GET"],
      ["/api/exposures", "POST"],
      ["/api/exposures/7", "PATCH"],
      ["/api/exposures/7", "DELETE"],
      ["/api/exposures/ingress-import", "POST"],
      ["/api/exposures/from-checks?canvas_id=4", "POST"],
    ]);
    expect(JSON.parse(f.mock.calls[14][1]?.body as string)).toMatchObject({
      dry_run: true,
    });
  });
});

describe("backups, power, updates", () => {
  it("calls every endpoint with the right path and verb", async () => {
    const f = respond(200, []);
    vi.stubGlobal("fetch", f);
    await api.listBackups();
    await api.listBackups({ canvas_id: 4, node_id: 2, problems: true });
    await api.createBackup({ node_id: 2, name: "nightly" });
    await api.updateBackup(3, { tool: "restic" });
    await api.deleteBackup(3);
    await api.backupSummary(4);
    await api.listUps({ canvas_id: 4 });
    await api.createUps({ node_id: 2, name: "ups-rack" });
    await api.updateUps(5, { load_pct: 40 });
    await api.deleteUps(5);
    await api.listUpdates({ security: true });
    await api.createUpdate({ node_id: 2, package: "openssl" });
    await api.updateUpdate(6, { security: true });
    await api.deleteUpdate(6);
    await api.updateSummary(4);
    const calls = f.mock.calls.map((c) => [c[0], c[1]?.method]);
    expect(calls).toEqual([
      ["/api/backups", "GET"],
      ["/api/backups?canvas_id=4&node_id=2&problems=true", "GET"],
      ["/api/backups", "POST"],
      ["/api/backups/3", "PATCH"],
      ["/api/backups/3", "DELETE"],
      ["/api/backups/summary?canvas_id=4", "GET"],
      ["/api/ups?canvas_id=4", "GET"],
      ["/api/ups", "POST"],
      ["/api/ups/5", "PATCH"],
      ["/api/ups/5", "DELETE"],
      ["/api/updates?security=true", "GET"],
      ["/api/updates", "POST"],
      ["/api/updates/6", "PATCH"],
      ["/api/updates/6", "DELETE"],
      ["/api/updates/summary?canvas_id=4", "GET"],
    ]);
  });
});

describe("configs and logs", () => {
  it("calls every endpoint with the right path and verb", async () => {
    const f = respond(200, []);
    vi.stubGlobal("fetch", f);
    await api.listConfigs();
    await api.listConfigs({ canvas_id: 4, node_id: 2, name: "running" });
    await api.getConfig(7);
    await api.createConfig(2, { name: "running", content: "a" });
    await api.uploadConfig(2, new Blob(["a"]), "nginx");
    await api.updateConfig(7, { notes: "n" });
    await api.deleteConfig(7);
    await api.diffConfigs(7, 8);
    await api.listLogs();
    await api.listLogs({
      canvas_id: 4,
      node_id: 2,
      severity_max: 3,
      q: "disk",
      app: "smartd",
      before_id: 90,
      limit: 50,
    });
    await api.ingestLogs(2, { source: "agent", entries: [{ message: "x" }] });
    await api.clearLogs(2);
    const calls = f.mock.calls.map((c) => [c[0], c[1]?.method]);
    expect(calls).toEqual([
      ["/api/configs", "GET"],
      ["/api/configs?canvas_id=4&node_id=2&name=running", "GET"],
      ["/api/configs/7", "GET"],
      ["/api/nodes/2/configs", "POST"],
      ["/api/nodes/2/configs/upload", "POST"],
      ["/api/configs/7", "PATCH"],
      ["/api/configs/7", "DELETE"],
      ["/api/configs/diff?a=7&b=8", "GET"],
      ["/api/logs", "GET"],
      [
        "/api/logs?canvas_id=4&node_id=2&severity_max=3&q=disk&app=smartd&before_id=90&limit=50",
        "GET",
      ],
      ["/api/nodes/2/logs", "POST"],
      ["/api/nodes/2/logs", "DELETE"],
    ]);
  });

  it("uploads as multipart without a content type header", async () => {
    const f = respond(201, { created: true });
    vi.stubGlobal("fetch", f);
    await api.uploadConfig(2, new Blob(["a"]), "nginx");
    const init = f.mock.calls[0][1];
    expect(init?.body).toBeInstanceOf(FormData);
    expect((init?.body as FormData).get("name")).toBe("nginx");
    expect(init?.headers as Record<string, string>).not.toHaveProperty(
      "Content-Type",
    );
  });
});
