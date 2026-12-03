import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig, parseEnvFile } from "../src/config.js";

const files = (m: Record<string, string>) => (p: string) => m[p] ?? null;

describe("parseEnvFile", () => {
  it("handles comments, quotes and blanks", () => {
    const v = parseEnvFile(
      ['# c', 'A=1', 'B="two words"', "C='x y'", "", "D=plain # trailing", "export E=5"].join("\n"),
    );
    expect(v).toEqual({ A: "1", B: "two words", C: "x y", D: "plain", E: "5" });
  });
});

describe("loadConfig", () => {
  const base = { GRIDHAVEN_URL: "http://h:8080/", GRIDHAVEN_AGENT_TOKEN: "gha_x" };

  it("strips trailing slash and applies defaults", () => {
    const c = loadConfig([], base, files({}));
    expect(c.url).toBe("http://h:8080");
    expect(c.intervalS).toBe(30);
    expect(c.stateDir).toBe("/var/lib/gridhaven-agent");
    expect(c.once).toBe(false);
    expect(c.hostRoot).toBe("");
  });

  it("reads the host root from env or flag and trims the trailing slash", () => {
    expect(loadConfig([], { ...base, GRIDHAVEN_HOST_ROOT: "/host/" }, files({})).hostRoot).toBe("/host");
    expect(loadConfig(["--host-root", "/mnt/h"], base, files({})).hostRoot).toBe("/mnt/h");
  });

  it("applies precedence flags > env > env file", () => {
    const f = files({
      "/etc/gridhaven-agent.env": "GRIDHAVEN_URL=http://file\nGRIDHAVEN_AGENT_TOKEN=gha_f\nAGENT_NAME=file\nAGENT_TAGS=a,b",
    });
    const c = loadConfig(["--name", "flag", "--once"], { AGENT_NAME: "env", GRIDHAVEN_URL: "http://env" }, f);
    expect(c.name).toBe("flag");
    expect(c.url).toBe("http://env");
    expect(c.token).toBe("gha_f");
    expect(c.tags).toEqual(["a", "b"]);
    expect(c.once).toBe(true);
  });

  it("prefers --env-file over defaults", () => {
    const f = files({
      "/etc/gridhaven-agent.env": "GRIDHAVEN_URL=http://etc",
      "/x.env": "GRIDHAVEN_URL=http://x\nGRIDHAVEN_ENROLMENT_KEY=ghk_1",
    });
    const c = loadConfig(["--env-file", "/x.env"], {}, f);
    expect(c.url).toBe("http://x");
    expect(c.key).toBe("ghk_1");
  });

  it("falls back to ./.env", () => {
    const c = loadConfig([], {}, files({ "./.env": "GRIDHAVEN_URL=http://d\nGRIDHAVEN_AGENT_TOKEN=gha_d" }));
    expect(c.url).toBe("http://d");
  });

  it("clamps interval", () => {
    expect(loadConfig(["--interval", "1"], base, files({})).intervalS).toBe(10);
    expect(loadConfig(["--interval=99999"], base, files({})).intervalS).toBe(3600);
  });

  it("errors without credentials, without url, on bad scheme", () => {
    expect(() => loadConfig([], { GRIDHAVEN_URL: "http://h" }, files({}))).toThrow(ConfigError);
    expect(() => loadConfig([], { GRIDHAVEN_URL: "http://h" }, files({}))).toThrow(/no credentials/);
    expect(() => loadConfig([], { GRIDHAVEN_AGENT_TOKEN: "gha_x" }, files({}))).toThrow(/GRIDHAVEN_URL/);
    expect(() => loadConfig([], { ...base, GRIDHAVEN_URL: "ftp://h" }, files({}))).toThrow(ConfigError);
  });

  it("never puts secrets in error messages", () => {
    try {
      loadConfig([], { GRIDHAVEN_URL: "http://h", GRIDHAVEN_AGENT_TOKEN: "gha_secret123x" }, files({}));
      loadConfig([], { GRIDHAVEN_URL: "http://h", GRIDHAVEN_AGENT_TOKEN: "bad_secret123x" }, files({}));
    } catch (e) {
      expect((e as Error).message).not.toMatch(/secret123x/);
    }
  });

  describe("extras", () => {
    it("defaults", () => {
      const c = loadConfig([], base, files({}));
      expect(c.docker).toBeNull();
      expect(c.units).toEqual([]);
      expect(c.updates).toEqual({ everyS: 21600 });
      expect(c.tlsHosts).toEqual([]);
    });

    it("docker, updates switches", () => {
      const c = loadConfig([], { ...base, GRIDHAVEN_DOCKER: "1", GRIDHAVEN_DOCKER_SOCKET: "/s.sock" }, files({}));
      expect(c.docker).toEqual({ socket: "/s.sock" });
      expect(loadConfig([], { ...base, GRIDHAVEN_DOCKER: "1" }, files({})).docker).toEqual({ socket: "/var/run/docker.sock" });
      expect(loadConfig([], { ...base, GRIDHAVEN_UPDATES: "0" }, files({})).updates).toBeNull();
      expect(loadConfig([], { ...base, GRIDHAVEN_UPDATES_EVERY: "5" }, files({})).updates).toEqual({ everyS: 600 });
      expect(loadConfig([], { ...base, GRIDHAVEN_UPDATES_EVERY: "7200" }, files({})).updates).toEqual({ everyS: 7200 });
    });

    it("suffixes units and enforces the limit", () => {
      expect(loadConfig([], { ...base, GRIDHAVEN_UNITS: "nginx.service, sshd,docker.socket" }, files({})).units).toEqual([
        "nginx.service", "sshd.service", "docker.socket",
      ]);
      expect(loadConfig(["--units", "a,b"], base, files({})).units).toEqual(["a.service", "b.service"]);
      const many = Array.from({ length: 101 }, (_, i) => `u${i}`).join(",");
      expect(() => loadConfig([], { ...base, GRIDHAVEN_UNITS: many }, files({}))).toThrow(ConfigError);
      expect(() => loadConfig([], { ...base, GRIDHAVEN_UNITS: "--now" }, files({}))).toThrow(ConfigError);
    });

    it("parses tls hosts and names a bad entry", () => {
      expect(loadConfig([], { ...base, GRIDHAVEN_TLS_HOSTS: "a.test, b.test:8443" }, files({})).tlsHosts).toEqual([
        { host: "a.test", port: 443 }, { host: "b.test", port: 8443 },
      ]);
      expect(() => loadConfig([], { ...base, GRIDHAVEN_TLS_HOSTS: "ok.test,bad host" }, files({}))).toThrow(/bad host/);
      expect(() => loadConfig(["--tls-hosts", "x.test:99999"], base, files({}))).toThrow(/x\.test:99999/);
    });
  });
});

describe("GRIDHAVEN_CHECKS", () => {
  const base = { GRIDHAVEN_URL: "http://h:8080/", GRIDHAVEN_AGENT_TOKEN: "gha_x" };
  const parse = (v: string) => loadConfig([], { ...base, GRIDHAVEN_CHECKS: v }, files({})).checks;

  it("defaults to none", () => {
    expect(loadConfig([], base, files({})).checks).toEqual([]);
  });

  it("parses valid entries", () => {
    expect(
      parse(" tcp://db.test:5432 ; HTTPS://a.test/health|status=204|keyword=ok ;tcp://[::1]:22;"),
    ).toEqual([
      { key: "tcp://db.test:5432", kind: "tcp", target: "db.test", port: 5432 },
      {
        key: "https://a.test/health|status=204|keyword=ok",
        kind: "http",
        target: "https://a.test/health",
        expect_status: 204,
        keyword: "ok",
      },
      { key: "tcp://[::1]:22", kind: "tcp", target: "::1", port: 22 },
    ]);
  });

  it("reads the --checks flag", () => {
    const c = loadConfig(["--checks", "tcp://a.test:1"], base, files({})).checks;
    expect(c).toHaveLength(1);
  });

  it.each([
    "tcp://host",
    "tcp://host:0",
    "tcp://host:70000",
    "ftp://host/x",
    "host:80",
    "http://",
    "http://a.test|status=99",
    "http://a.test|status=600",
    "http://a.test|keyword=",
    "http://a.test|bogus=1",
    "tcp://a.test:80|status=200",
  ])("rejects %s", (v) => {
    expect(() => parse(v)).toThrow(ConfigError);
    expect(() => parse(v)).toThrow(/GRIDHAVEN_CHECKS: invalid entry/);
  });

  it("rejects a keyword over 255 characters", () => {
    expect(() => parse(`http://a.test|keyword=${"x".repeat(256)}`)).toThrow(ConfigError);
  });

  it("limits to 20 entries", () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => `tcp://h${i}.test:80`).join(";");
    expect(parse(many(20))).toHaveLength(20);
    expect(() => parse(many(21))).toThrow(/at most 20/);
  });

  it("removes duplicates", () => {
    expect(parse("tcp://A.test:80;tcp://A.test:80; HTTP://x.test/ ;http://x.test/")).toHaveLength(2);
  });

  it("parses self-update from env and flag, off by default", () => {
    expect(loadConfig([], base, files({})).selfUpdate).toBe(false);
    for (const v of ["1", "true", "yes", "YES"]) {
      expect(loadConfig([], { ...base, GRIDHAVEN_SELF_UPDATE: v }, files({})).selfUpdate).toBe(true);
    }
    expect(loadConfig([], { ...base, GRIDHAVEN_SELF_UPDATE: "0" }, files({})).selfUpdate).toBe(false);
    expect(loadConfig(["--self-update"], base, files({})).selfUpdate).toBe(true);
  });
});
