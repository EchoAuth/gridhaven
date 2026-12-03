import fs from "node:fs";
import { ExitError, runAgent } from "./agent.js";
import { Client } from "./client.js";
import { ConfigError, loadConfig, type ReadFile } from "./config.js";
import { VERSION } from "./version.js";

const HELP = `gridhaven-agent ${VERSION}

Usage: gridhaven-agent [options]

  --url <url>          Main station URL (GRIDHAVEN_URL)
  --token <gha_...>    Agent token (GRIDHAVEN_AGENT_TOKEN)
  --key <ghk_...>      Enrolment key (GRIDHAVEN_ENROLMENT_KEY)
  --name <name>        Node name (AGENT_NAME)
  --tags <a,b>         Comma separated tags (AGENT_TAGS)
  --interval <s>       Report interval, 10-3600, default 30 (GRIDHAVEN_INTERVAL)
  --state-dir <dir>    State directory (GRIDHAVEN_STATE_DIR)
  --env-file <path>    Env file (default /etc/gridhaven-agent.env, then ./.env)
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
  try {
    const cfg = loadConfig(argv, process.env, readFile);
    return await runAgent(cfg, {
      client: new Client(cfg.url),
      readFile,
      log,
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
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
