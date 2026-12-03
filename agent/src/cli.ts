import fs from "node:fs";
import { ExitError, runAgent } from "./agent.js";
import { ClockSkew } from "./clock.js";
import { Client } from "./client.js";
import { runDoctor } from "./doctor.js";
import { ConfigError, loadConfig, type ReadFile } from "./config.js";
import { VERSION } from "./version.js";

const HELP = `gridhaven-agent ${VERSION}

Usage: gridhaven-agent [options]
       gridhaven-agent doctor [options]   check config, server, clock and state; exit 1 on failure

  --url <url>          Main station URL (GRIDHAVEN_URL)
  --token <gha_...>    Agent token (GRIDHAVEN_AGENT_TOKEN)
  --key <ghk_...>      Enrolment key (GRIDHAVEN_ENROLMENT_KEY)
  --name <name>        Node name (AGENT_NAME)
  --tags <a,b>         Comma separated tags (AGENT_TAGS)
  --interval <s>       Report interval, 10-3600, default 30 (GRIDHAVEN_INTERVAL)
  --state-dir <dir>    State directory (GRIDHAVEN_STATE_DIR)
  --host-root <dir>    Read /proc and disks under this root, e.g. /host in Docker (GRIDHAVEN_HOST_ROOT)
  --units <a,b>        systemd units to report, e.g. nginx.service,sshd (GRIDHAVEN_UNITS)
  --tls-hosts <h,h:p>  TLS hosts whose certificate expiry to report (GRIDHAVEN_TLS_HOSTS)
  --checks <entry;entry>  tcp:// and http(s):// checks to probe and report (GRIDHAVEN_CHECKS)
  --env-file <path>    Env file (default /etc/gridhaven-agent.env, then ./.env)
  --self-update        Let the main station replace this bundle with a newer one, then exit 75 so
                       systemd restarts it (GRIDHAVEN_SELF_UPDATE=1); off under npx and Docker
  --once               Report once and exit
  --help, --version
`;

const readFile: ReadFile = (p) => {
  try {
    return fs.readFileSync(p, "utf8");
  } catch {
    return null;
  }
};

const log = (line: string): void => {
  console.log(`${new Date().toISOString()} ${line}`);
};

async function main(): Promise<number> {
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) {
    process.stdout.write(HELP);
    return 0;
  }
  if (argv.includes("--version")) {
    console.log(VERSION);
    return 0;
  }
  if (argv[0] === "doctor") {
    return runDoctor(argv.slice(1), { env: process.env, readFile, print: (l) => console.log(l) });
  }
  const ac = new AbortController();
  let signals = 0;
  const onSignal = (name: string): void => {
    signals++;
    if (signals > 1) process.exit(130);
    log(`${name} received, shutting down`);
    ac.abort();
  };
  process.on("SIGTERM", () => onSignal("SIGTERM"));
  process.on("SIGINT", () => onSignal("SIGINT"));
  try {
    const cfg = loadConfig(argv, process.env, readFile);
    const clock = new ClockSkew();
    return await runAgent(cfg, {
      client: new Client(cfg.url, fetch, (d) => clock.observe(d)),
      clock,
      signal: ac.signal,
      readFile,
      log,
      sleep: (ms, signal) =>
        new Promise<void>((resolve) => {
          const done = (): void => {
            clearTimeout(timer);
            signal?.removeEventListener("abort", done);
            resolve();
          };
          const timer = setTimeout(done, ms);
          if (signal?.aborted) done();
          else signal?.addEventListener("abort", done, { once: true });
        }),
    });
  } catch (e) {
    if (e instanceof ConfigError) {
      console.error(`config error: ${e.message}`);
      return 2;
    }
    if (e instanceof ExitError) {
      console.error(e.message);
      return e.code;
    }
    console.error(`fatal: ${(e as Error).message}`);
    return 1;
  }
}

process.exitCode = await main();
