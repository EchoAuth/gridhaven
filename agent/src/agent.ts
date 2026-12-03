import os from "node:os";
import { collect, type Metrics, type Sample } from "./collect.js";
import { Client, HttpError, type EnrollBody, type ReportBody } from "./client.js";
import type { Config, ReadFile } from "./config.js";
import { loadState, machineId, saveState, type State } from "./state.js";
import { VERSION } from "./version.js";

export class ExitError extends Error {
  constructor(
    public code: number,
    message: string,
  ) {
    super(message);
  }
}

export interface Deps {
  client: Pick<Client, "enroll" | "enrollKey" | "report">;
  readFile: ReadFile;
  log: (line: string) => void;
  sleep: (ms: number) => Promise<void>;
  collect?: (prev: Sample | null) => Promise<{ metrics: Metrics; sample: Sample }>;
  /** Stop the loop when this returns true (tests). */
  stopped?: () => boolean;
}

function osName(readFile: ReadFile): string {
  const text = readFile("/etc/os-release");
  const m = text ? /^PRETTY_NAME=(.*)$/m.exec(text) : null;
  if (m?.[1]) return m[1].trim().replace(/^["']|["']$/g, "");
  return os.type();
}

function enrollBody(cfg: Config, state: State, readFile: ReadFile): EnrollBody {
  const body: EnrollBody = {
    agent_uid: state.agent_uid,
    hostname: os.hostname(),
    os: osName(readFile),
    kernel: os.release(),
    version: VERSION,
    interval_s: cfg.intervalS,
    tags: cfg.tags,
  };
  if (cfg.name) body.name = cfg.name;
  const mid = machineId(readFile);
  if (mid) body.machine_id = mid;
  return body;
}

export async function runAgent(cfg: Config, deps: Deps): Promise<number> {
  const { client, log, sleep } = deps;
  const doCollect = deps.collect ?? collect;
  const state = loadState(cfg.stateDir);
  let interval = cfg.intervalS;

  const enrol = async (): Promise<void> => {
    const body = enrollBody(cfg, state, deps.readFile);
    if (cfg.token) {
      const r = await client.enroll(cfg.token, body);
      state.node_id = r.node_id;
      interval = r.interval_s ?? interval;
    } else if (state.token) {
      // token saved from a previous key enrolment
      const r = await client.enroll(state.token, body);
      state.node_id = r.node_id;
      interval = r.interval_s ?? interval;
    } else if (cfg.key) {
      if (!body.machine_id) throw new ExitError(2, "enrolment key needs /etc/machine-id");
      const r = await client.enrollKey(cfg.key, body);
      if (r.token) state.token = r.token;
      if (r.agent_uid) state.agent_uid = r.agent_uid;
      state.node_id = r.node_id;
      interval = r.interval_s ?? interval;
    }
    saveState(cfg.stateDir, state);
    log(`enrolled as node ${state.node_id ?? "?"} (uid ${state.agent_uid})`);
  };

  const tokenNow = (): string => (cfg.token ?? state.token) as string;

  try {
    await enrol();
  } catch (e) {
    if (e instanceof HttpError && (e.status === 401 || e.status === 403)) {
      throw new ExitError(2, `enrolment rejected (${e.status}): ${e.detail}`);
    }
    if (e instanceof ExitError) throw e;
    log(`enrolment failed: ${(e as Error).message}`);
    if (cfg.once) return 1;
    // keep trying on the next loop via the 409 path
  }

  let prev: Sample | null = null;
  let reenrolled = false;
  for (;;) {
    let delay = interval;
    try {
      const { metrics, sample } = await doCollect(prev);
      prev = sample;
      const body: ReportBody = {
        agent_uid: state.agent_uid,
        sent_at: new Date().toISOString(),
        version: VERSION,
        ...metrics,
        public_ip: null,
      };
      const res = await client.report(tokenNow(), body);
      reenrolled = false;
      delay = res.next_in_s;
      log(`reported cpu=${metrics.cpu_pct}% mem=${metrics.mem_pct}% next in ${delay}s`);
    } catch (e) {
      if (e instanceof HttpError && e.status === 401) {
        throw new ExitError(2, "token rejected (401): create a new token in Settings > Agents");
      }
      if (e instanceof HttpError && e.status === 409 && !reenrolled) {
        reenrolled = true;
        log("server does not know this agent; enrolling again");
        try {
          await enrol();
          continue;
        } catch (e2) {
          if (e2 instanceof HttpError && e2.status === 401) {
            throw new ExitError(2, "token rejected (401): create a new token in Settings > Agents");
          }
          log(`re-enrolment failed: ${(e2 as Error).message}`);
        }
      } else {
        log(`report failed: ${(e as Error).message}`);
      }
      if (cfg.once) return 1;
    }
    if (cfg.once && !reenrolled) return 0;
    if (deps.stopped?.()) return 0;
    await sleep(Math.max(1, delay) * 1000);
    if (deps.stopped?.()) return 0;
  }
}
