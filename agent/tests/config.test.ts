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
});
