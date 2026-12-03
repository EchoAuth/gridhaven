import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export interface UpdateOffer {
  version: string;
  url: string;
  sha256: string;
}

export interface UpdateDeps {
  download: (url: string) => Promise<Uint8Array>;
  writeFile: (file: string, data: Uint8Array, mode: number) => void;
  /** Flush the file's data to disk. */
  fsync: (file: string) => void;
  rename: (from: string, to: string) => void;
  unlink: (file: string) => void;
  log: (line: string) => void;
  addError: (kind: string, e: unknown) => void;
  rand?: () => string;
}

export function selfUpdateBlocker(
  env: Record<string, string | undefined>,
  bundlePath: string,
  exists: (p: string) => boolean,
): string | null {
  if (bundlePath.includes("/_npx/") || env["npm_execpath"]) return "npx";
  if (exists("/.dockerenv") || env["GRIDHAVEN_IN_DOCKER"] === "1") return "docker";
  if (!bundlePath.endsWith(".mjs")) return "not a bundle";
  return null;
}

export function realUpdateDeps(
  download: (url: string) => Promise<Uint8Array>,
  log: (line: string) => void,
  addError: (kind: string, e: unknown) => void,
): UpdateDeps {
  return {
    download,
    log,
    addError,
    writeFile: (file, data, mode) => fs.writeFileSync(file, data, { mode, flag: "wx" }),
    fsync: (file) => {
      const fd = fs.openSync(file, "r");
      try {
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
    },
    rename: (a, b) => fs.renameSync(a, b),
    unlink: (file) => fs.rmSync(file, { force: true }),
  };
}

export async function applyUpdate(
  offer: UpdateOffer,
  bundlePath: string,
  deps: UpdateDeps,
): Promise<"updated" | "skipped" | "failed"> {
  const { log, addError } = deps;
  if (!/^[0-9a-f]{64}$/.test(offer.sha256)) {
    log("self-update skipped: the offer has no valid sha256");
    return "skipped";
  }
  let data: Uint8Array;
  try {
    data = await deps.download(offer.url);
  } catch (e) {
    log(`self-update download failed: ${(e as Error).message}`);
    addError("self-update", e);
    return "failed";
  }
  const got = createHash("sha256").update(data).digest("hex");
  if (got !== offer.sha256) {
    const err = new Error(`sha256 mismatch for ${offer.version}`);
    log(`self-update failed: ${err.message}`);
    addError("self-update", err);
    return "failed";
  }
  const rand = deps.rand ?? ((): string => randomBytes(6).toString("hex"));
  const tmp = path.join(path.dirname(bundlePath), `.gridhaven-agent.${rand()}.tmp`);
  try {
    deps.writeFile(tmp, data, 0o755);
    deps.fsync(tmp);
    deps.rename(tmp, bundlePath);
  } catch (e) {
    try {
      deps.unlink(tmp);
    } catch {
      // nothing left to clean
    }
    log(`self-update failed: ${(e as Error).message}`);
    addError("self-update", e);
    return "failed";
  }
  return "updated";
}
