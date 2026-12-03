import { execFile } from "node:child_process";

export interface ExecResult {
  stdout: string;
  code: number;
}
export type Exec = (cmd: string, args: string[], opts: { timeoutMs: number }) => Promise<ExecResult>;
export type Which = (cmd: string) => boolean;

/** Runs a command without a shell. A non-zero exit resolves with its code; spawn failures and timeouts reject. */
export const defaultExec: Exec = (cmd, args, { timeoutMs }) =>
  new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024, encoding: "utf8" }, (err, stdout) => {
      if (!err) return resolve({ stdout, code: 0 });
      const e = err as NodeJS.ErrnoException & { killed?: boolean };
      if (typeof e.code === "number" && !e.killed) return resolve({ stdout: stdout ?? "", code: e.code });
      reject(e.killed ? new Error(`${cmd} timed out`) : e);
    });
  });
