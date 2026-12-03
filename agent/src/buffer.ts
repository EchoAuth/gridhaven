import fs from "node:fs";
import path from "node:path";
import type { BacklogSample } from "./client.js";

interface Item {
  line: string;
  sample: BacklogSample;
}

/** Bounded on-disk queue of samples that could not be sent, oldest first. */
export class OfflineBuffer {
  readonly file: string;
  /** Lines skipped as unreadable when the file was loaded. */
  corrupt = 0;
  private items: Item[] = [];
  private bytes = 0;

  constructor(
    private dir: string,
    private maxItems = 2880,
    private maxBytes = 2 * 1024 * 1024,
  ) {
    this.file = path.join(dir, "buffer.jsonl");
    this.load();
  }

  private load(): void {
    let text: string;
    try {
      text = fs.readFileSync(this.file, "utf8");
    } catch {
      return;
    }
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      try {
        const sample = JSON.parse(line) as BacklogSample;
        if (!sample || typeof sample !== "object" || typeof sample.sent_at !== "string") {
          throw new Error("not a sample");
        }
        this.items.push({ line, sample });
        this.bytes += Buffer.byteLength(line) + 1;
      } catch {
        this.corrupt++;
      }
    }
    this.trim();
  }

  private trim(): void {
    while (this.items.length > 0 && (this.items.length > this.maxItems || this.bytes > this.maxBytes)) {
      const old = this.items.shift() as Item;
      this.bytes -= Buffer.byteLength(old.line) + 1;
    }
  }

  /** Write the file atomically (tmp + rename, mode 0600). */
  flush(): void {
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const tmp = `${this.file}.${process.pid}.tmp`;
    const body = this.items.map((i) => i.line + "\n").join("");
    fs.writeFileSync(tmp, body, { mode: 0o600 });
    fs.chmodSync(tmp, 0o600);
    fs.renameSync(tmp, this.file);
  }

  push(sample: BacklogSample): void {
    const line = JSON.stringify(sample);
    this.items.push({ line, sample });
    this.bytes += Buffer.byteLength(line) + 1;
    this.trim();
    this.flush();
  }

  peek(n: number): BacklogSample[] {
    return this.items.slice(0, Math.max(0, n)).map((i) => i.sample);
  }

  drop(n: number): void {
    const gone = this.items.splice(0, Math.max(0, n));
    for (const i of gone) this.bytes -= Buffer.byteLength(i.line) + 1;
    this.flush();
  }

  size(): number {
    return this.items.length;
  }
}
