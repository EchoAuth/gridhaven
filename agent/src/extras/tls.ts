import net from "node:net";
import tls from "node:tls";

export interface Cert {
  host: string;
  port: number;
  expires_at: string | null;
  days_left: number | null;
  issuer: string;
  subject: string;
  error?: string;
}
export interface TlsTarget {
  host: string;
  port: number;
}

type Name = Record<string, string | string[] | undefined> | undefined;
export interface Peer {
  valid_to?: string;
  issuer?: Name;
  subject?: Name;
}

function cn(n: Name): string {
  const v = n?.["CN"] ?? n?.["O"];
  return (Array.isArray(v) ? v[0] : v) ?? "";
}

export function certInfo(peer: Peer, now: number): Omit<Cert, "host" | "port"> {
  const t = peer.valid_to ? Date.parse(peer.valid_to) : NaN;
  if (Number.isNaN(t)) throw new Error("certificate has no expiry date");
  return {
    expires_at: new Date(t).toISOString(),
    days_left: Math.floor((t - now) / 86_400_000),
    issuer: cn(peer.issuer),
    subject: cn(peer.subject),
  };
}

export function checkCert(target: TlsTarget, now: () => number = Date.now, timeoutMs = 10_000): Promise<Cert> {
  const { host, port } = target;
  return new Promise<Cert>((resolve) => {
    let settled = false;
    const finish = (c: Cert): void => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(c);
    };
    const fail = (e: unknown): void =>
      finish({
        host, port, expires_at: null, days_left: null, issuer: "", subject: "",
        error: (e instanceof Error ? e.message : String(e)).slice(0, 200),
      });
    const socket = tls.connect({ host, port, ...(net.isIP(host) ? {} : { servername: host }), rejectUnauthorized: false }, () => {
      try {
        finish({ host, port, ...certInfo(socket.getPeerCertificate(), now()) });
      } catch (e) {
        fail(e);
      }
    });
    socket.setTimeout(timeoutMs, () => fail(new Error("timed out")));
    socket.on("error", fail);
  });
}

/** Checks all hosts concurrently; results are cached for `everyMs`. */
export function createTlsCollector(
  targets: TlsTarget[],
  now: () => number = Date.now,
  everyMs = 3_600_000,
  check: (t: TlsTarget) => Promise<Cert> = (t) => checkCert(t, now),
): () => Promise<Cert[]> {
  let cached: Cert[] | null = null;
  let at = 0;
  return async () => {
    if (cached && now() - at < everyMs) return cached;
    cached = await Promise.all(targets.map(check));
    at = now();
    return cached;
  };
}
