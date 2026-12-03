import { describe, expect, it } from "vitest";
import { ansiblePlaybook, bulkSshScript, envFile, installCommand, parseHosts, parseTags, shellQuote } from "./agentInstall";

const O = "https://gh.example.com";

describe("agentInstall", () => {
  it("builds a token command and omits empty tags", () => {
    expect(installCommand(O, { token: "gha_abc", name: "web", tags: [] })).toBe(
      "curl -fsSL https://gh.example.com/agent/install.sh | sh -s -- --url https://gh.example.com --token gha_abc --name web",
    );
  });
  it("adds tags and uses a key", () => {
    const c = installCommand(O, { key: "ghk_x", tags: ["a", "b"] });
    expect(c).toContain("--key ghk_x --name vps-1 --tags a,b");
    expect(c).not.toContain("--token");
  });
  it("quotes unsafe values", () => {
    expect(shellQuote("my host")).toBe("'my host'");
    expect(shellQuote("it's")).toBe("'it'\\''s'");
    expect(installCommand(O, { token: "gha_1", name: "my host", tags: [] })).toContain("--name 'my host'");
  });
  it("writes an env file", () => {
    expect(envFile(O, "gha_abc")).toBe("GRIDHAVEN_URL=https://gh.example.com\nGRIDHAVEN_AGENT_TOKEN=gha_abc\n");
  });
  it("parses tags", () => {
    expect(parseTags(" a, b,,a ")).toEqual(["a", "b"]);
  });
});

describe("parseHosts", () => {
  it("parses the three line forms, skipping comments and blanks", () => {
    const r = parseHosts("# fleet\n\nvps-fra-1.example.com\nroot@10.0.0.5 nas\nweb.lan db-1\n");
    expect(r.errors).toEqual([]);
    expect(r.hosts).toEqual([
      { host: "vps-fra-1.example.com", name: "vps-fra-1" },
      { host: "10.0.0.5", user: "root", name: "nas" },
      { host: "web.lan", name: "db-1" },
    ]);
  });

  it("drops duplicates silently", () => {
    const r = parseHosts("a.lan\na.lan\nroot@a.lan");
    expect(r.errors).toEqual([]);
    expect(r.hosts).toHaveLength(2);
  });

  it("reports invalid host, user and name with line numbers", () => {
    const r = parseHosts("ok.lan\nbad host!\nBad@x.lan\ny.lan na$me\na b c");
    expect(r.hosts).toHaveLength(1);
    expect(r.errors).toHaveLength(4);
    expect(r.errors[0]).toMatch(/^line 2: /);
    expect(r.errors[1]).toMatch(/^line 3: invalid user/);
    expect(r.errors[2]).toMatch(/^line 4: invalid name/);
    expect(r.errors[3]).toMatch(/^line 5: /);
  });

  it("allows 500 hosts and errors on 501", () => {
    const mk = (n: number) => Array.from({ length: n }, (_, i) => `h${i}.lan`).join("\n");
    expect(parseHosts(mk(500)).errors).toEqual([]);
    const r = parseHosts(mk(501));
    expect(r.hosts).toHaveLength(500);
    expect(r.errors).toEqual(["line 501: too many hosts (limit 500)"]);
  });
});

describe("bulkSshScript", () => {
  const hosts = [
    { host: "a.lan", name: "a" },
    { host: "b.lan", user: "deploy", name: "b" },
    { host: "c.lan", name: "a'b; rm -rf /" },
  ];
  const s = bulkSshScript(O, { key: "ghk_secret", tags: ["edge", "eu"], hosts, sshUser: "root" });

  it("has the header, key once, and failure handling", () => {
    expect(s.startsWith("#!/bin/sh\nset -u\n")).toBe(true);
    expect(s.split("ghk_secret")).toHaveLength(2);
    expect(s).toContain("GRIDHAVEN_KEY=ghk_secret\n");
    expect(s).toContain("exit 1");
    expect(s).toContain("BatchMode=yes");
    expect(s).toContain("ok $OK, failed $FAILED");
    expect(s).toContain("--tags edge,eu");
  });

  it("leaves key and name for the local shell to expand", () => {
    expect(s).not.toContain("\\$GRIDHAVEN_KEY");
    expect(s).not.toContain("\\$2");
    expect(s).toContain('--key $(sq "$GRIDHAVEN_KEY") --name $(sq "$2")');
  });

  it("emits one run line per host, user precedence and quoting", () => {
    const runs = s.split("\n").filter((l) => l.startsWith("run "));
    expect(runs).toEqual([
      "run 'root@a.lan' a",
      "run 'deploy@b.lan' b",
      "run 'root@c.lan' 'a'\\''b; rm -rf /'",
    ]);
  });

  it("uses the bare host with no user and omits tags when empty", () => {
    const t = bulkSshScript(O, { key: "ghk_k", tags: [], hosts: [hosts[0]] });
    expect(t).toContain("run a.lan a\n");
    expect(t).not.toContain("--tags");
  });
});

describe("ansiblePlaybook", () => {
  const p = ansiblePlaybook(O, { key: "ghk_secret", tags: ["edge"] });
  it("has the required tasks and safety flags", () => {
    expect(p).toContain("hosts: gridhaven_agents");
    expect(p).toContain("become: true");
    expect(p).toContain("ansible-vault");
    expect(p).toContain("ansible.builtin.get_url");
    expect(p).toContain("mode: \"0700\"");
    expect(p).toContain("ansible.builtin.command");
    expect(p).toContain("no_log: true");
    expect(p).toContain("creates: /etc/gridhaven-agent.env");
    expect(p).toContain('--key "{{ gridhaven_enrolment_key }}"');
    expect(p).toContain('--name "{{ inventory_hostname_short }}"');
    expect(p.split("ghk_secret")).toHaveLength(2);
    expect(p).toContain("--tags edge");
  });
  it("omits --tags when none", () => {
    expect(ansiblePlaybook(O, { key: "ghk_k", tags: [] })).not.toContain("--tags");
  });
});
