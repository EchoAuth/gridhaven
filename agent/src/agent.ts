import fs from "node:fs";
import os from "node:os";
import { collect, type Metrics, type Sample } from "./collect.js";
import { nextDelayMs, retryAfterMs } from "./backoff.js";
import { OfflineBuffer } from "./buffer.js";
import { ClockSkew } from "./clock.js";
import { Client, HttpError, type EnrollBody, type ReportBody, type ReportResult } from "./client.js";
import { collectExtras, createExtras, type Extras } from "./extras/index.js";
import type { Config, ReadFile } from "./config.js";
import { applyUpdate, realUpdateDeps, selfUpdateBlocker, type UpdateDeps } from "./selfupdate.js";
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

const BATCH_MAX = 50;
const ERRORS_MAX = 10;
const ERROR_LEN = 200;
const GRACE_MS = 5000;
const REPLAY_GAP_MS = 5000;

export interface Deps {
  client: Pick<Client, "enroll" | "enrollKey" | "report"> & Partial<Pick<Client, "download">>;
  readFile: ReadFile;
  log: (line: string) => void;
  /** Resolve after `ms`, or as soon as `signal` aborts. */
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  clock?: ClockSkew;
  buffer?: OfflineBuffer;
  /** Random source for backoff jitter (tests). */
  random?: () => number;
  /** Graceful shutdown: stop sleeping, finish the in-flight request, persist, return 0. */
  signal?: AbortSignal;
  collect?: (prev: Sample | null) => Promise<{ metrics: Metrics; sample: Sample }>;
  /** Optional collectors (tests inject fakes); default built from the config. */
  extras?: Extras;
  /** Self-update environment (tests inject fakes); defaults to the real process. */
  selfUpdate?: {
    env: Record<string, string | undefined>;
    bundlePath: string;
    exists: (p: string) => boolean;
    update?: UpdateDeps;
  };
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
  const mid = machineId(readFile, cfg.hostRoot);
  if (mid) body.machine_id = mid;
  return body;
}

export async function runAgent(cfg: Config, deps: Deps): Promise<number> {
  const { client, log, sleep, signal } = deps;
  const doCollect = deps.collect ?? ((prev: Sample | null) => collect(prev, cfg.hostRoot));
  const clock = deps.clock ?? new ClockSkew();
  const extras = deps.extras ?? createExtras(cfg);
  const rand = deps.random ?? Math.random;
  const state = loadState(cfg.stateDir);
  const buffer = deps.buffer ?? new OfflineBuffer(cfg.stateDir);
  let interval = cfg.intervalS;

  const su = deps.selfUpdate ?? {
    env: process.env,
    bundlePath: process.argv[1] ?? "",
    exists: (p: string) => fs.existsSync(p),
  };
  const blocker = cfg.selfUpdate ? selfUpdateBlocker(su.env, su.bundlePath, su.exists) : null;
  const selfUpdateOn = cfg.selfUpdate && blocker === null;
  if (cfg.selfUpdate && blocker !== null) log(`self-update requested but skipped: ${blocker}`);
  const attempted = new Set<string>();

  const errors: string[] = [];
  const addError = (kind: string, e: unknown): void => {
    const msg = e instanceof Error ? e.message : String(e);
    errors.push(`${kind}: ${msg}`.slice(0, ERROR_LEN));
    if (errors.length > ERRORS_MAX) errors.shift();
  };
  const isAborted = (): boolean => signal?.aborted === true || deps.stopped?.() === true;
  const safe = (what: string, fn: () => void): void => {
    try {
      fn();
    } catch (e) {
      log(`${what} failed: ${(e as Error).message}`);
      addError("buffer", e);
    }
  };

  /** Wait for a request, but give up 5 s after an abort. */
  const grace = <T>(p: Promise<T>): Promise<T> => {
    if (!signal) return p;
    return new Promise<T>((resolve, reject) => {
      let timer: NodeJS.Timeout | undefined;
      const onAbort = (): void => {
        timer = setTimeout(() => reject(new Error("shutdown before the request finished")), GRACE_MS);
        timer.unref();
      };
      if (signal.aborted) onAbort();
      else signal.addEventListener("abort", onAbort, { once: true });
      const done = (): void => {
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
      };
      p.then(
        (v) => {
          done();
          resolve(v);
        },
        (err: unknown) => {
          done();
          reject(err as Error);
        },
      );
    });
  };

  const finish = (code: number): number => {
    safe("saving buffer", () => buffer.flush());
    safe("saving state", () => saveState(cfg.stateDir, state));
    return code;
  };

  const observeEnrol = (serverTime: string | undefined): void => {
    clock.observe(serverTime);
  };

  const enrol = async (): Promise<void> => {
    const body = enrollBody(cfg, state, deps.readFile);
    if (cfg.token) {
      const r = await grace(client.enroll(cfg.token, body));
      state.node_id = r.node_id;
      interval = r.interval_s ?? interval;
      observeEnrol(r.server_time);
    } else if (state.token) {
      // token saved from a previous key enrolment
      const r = await grace(client.enroll(state.token, body));
      state.node_id = r.node_id;
      interval = r.interval_s ?? interval;
      observeEnrol(r.server_time);
    } else if (cfg.key) {
      if (!body.machine_id) throw new ExitError(2, "enrolment key needs /etc/machine-id");
      const r = await grace(client.enrollKey(cfg.key, body));
      if (r.token) state.token = r.token;
      if (r.agent_uid) state.agent_uid = r.agent_uid;
      state.node_id = r.node_id;
      interval = r.interval_s ?? interval;
      observeEnrol(r.server_time);
    }
    saveState(cfg.stateDir, state);
    log(`enrolled as node ${state.node_id ?? "?"} (uid ${state.agent_uid})`);
  };

  const tokenNow = (): string => (cfg.token ?? state.token) as string;
  const tokenRejected = (): ExitError =>
    new ExitError(2, "token rejected (401): create a new token in Settings > Agents");

  try {
    await enrol();
  } catch (e) {
    if (e instanceof HttpError && (e.status === 401 || e.status === 403)) {
      throw new ExitError(2, `enrolment rejected (${e.status}): ${e.detail}`);
    }
    if (e instanceof ExitError) throw e;
    log(`enrolment failed: ${(e as Error).message}`);
    addError("enrol", e);
    if (cfg.once) return finish(1);
    // keep trying on the next loop via the 409 path
  }

  let prev: Sample | null = null;
  let reenrolled = false;
  let attempt = 0;
  let batchSize = BATCH_MAX;
  let warned = false;

  for (;;) {
    if (isAborted()) return finish(0);
    let delayMs = interval * 1000;
    let failed = false;
    try {
      let collected: { metrics: Metrics; sample: Sample } | null = null;
      try {
        collected = await doCollect(prev);
        prev = collected.sample;
      } catch (e) {
        log(`collector failed: ${(e as Error).message}`);
        addError("collector", e);
        failed = true;
      }
      if (collected) {
        const { metrics } = collected;
        const extraFields = await collectExtras(extras, (kind, e) => {
          log(`${kind} collector failed: ${(e as Error).message}`);
          addError(kind, e);
        });
        const sentAt = clock.now().toISOString();
        let res: ReportResult | undefined;
        for (;;) {
          const batch = buffer.peek(batchSize);
          const sentErrors = errors.slice();
          const body: ReportBody = {
            agent_uid: state.agent_uid,
            sent_at: sentAt,
            version: VERSION,
            ...metrics,
            ...extraFields,
            public_ip: null,
            self_update: selfUpdateOn,
          };
          if (batch.length > 0) body.backlog = batch;
          if (sentErrors.length > 0) body.errors = sentErrors;
          try {
            res = await grace(client.report(tokenNow(), body));
            safe("clearing buffer", () => buffer.drop(batch.length));
            errors.splice(0, sentErrors.length);
            break;
          } catch (e) {
            if (e instanceof HttpError && e.status === 413 && batch.length > 1) {
              batchSize = Math.max(1, Math.floor(batch.length / 2));
              continue;
            }
            if (e instanceof HttpError && e.status === 422 && batch.length > 0) {
              // the stored backlog is invalid; discard it rather than retry forever
              safe("clearing buffer", () => buffer.drop(batch.length));
              addError("report", e);
              log(`backlog rejected (${e.detail}); dropped ${batch.length} samples`);
              continue;
            }
            // keep this sample for the next successful report
            const retryable =
              !(e instanceof HttpError) || e.status >= 500 || e.status === 429 || e.status === 408;
            if (retryable || (e instanceof HttpError && e.status === 409)) {
              safe("saving sample", () => buffer.push({ sent_at: sentAt, ...metrics }));
            }
            throw e;
          }
        }
        reenrolled = false;
        attempt = 0;
        if (batchSize < BATCH_MAX && buffer.size() === 0) batchSize = BATCH_MAX;
        delayMs = Math.max(1, res.next_in_s) * 1000;
        if (buffer.size() > 0) delayMs = Math.min(delayMs, REPLAY_GAP_MS);
        log(`reported cpu=${metrics.cpu_pct}% mem=${metrics.mem_pct}% next in ${Math.round(delayMs / 1000)}s`);
        const offer = res.update;
        if (selfUpdateOn && offer && !attempted.has(offer.version)) {
          attempted.add(offer.version);
          const dl = client.download?.bind(client);
          const result = await applyUpdate(
            offer,
            su.bundlePath,
            su.update ??
              realUpdateDeps(
                dl ?? (async () => Promise.reject(new Error("download unavailable"))),
                log,
                addError,
              ),
          );
          if (result === "updated") {
            log(`updated to ${offer.version}, restarting`);
            return finish(75);
          }
        }
      }
    } catch (e) {
      if (e instanceof HttpError && e.status === 401) throw tokenRejected();
      if (isAborted()) return finish(0);
      if (e instanceof HttpError && e.status === 409 && !reenrolled) {
        reenrolled = true;
        log("server does not know this agent; enrolling again");
        try {
          await enrol();
          continue;
        } catch (e2) {
          if (e2 instanceof HttpError && e2.status === 401) throw tokenRejected();
          log(`re-enrolment failed: ${(e2 as Error).message}`);
          addError("enrol", e2);
        }
      } else {
        log(`report failed: ${(e as Error).message}`);
        addError("report", e);
      }
      failed = true;
      const wait = e instanceof HttpError ? retryAfterMs(e.retryAfter, Date.now()) : null;
      delayMs = wait ?? nextDelayMs(attempt, { rand });
      attempt++;
    }
    const warning = clock.skewWarning();
    if (warning && !warned) log(warning);
    warned = warning !== null;
    if (failed && cfg.once) return finish(1);
    if (!failed && cfg.once && !reenrolled) return finish(0);
    if (isAborted()) return finish(0);
    await sleep(Math.max(1000, delayMs), signal);
    if (isAborted()) return finish(0);
  }
}
