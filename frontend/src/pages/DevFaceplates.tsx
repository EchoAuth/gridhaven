import type { LinkKind, NodeType } from "../api/types";
import Faceplate, { type FaceplateStatus } from "../canvas/Faceplate";
import { linkGlyphs } from "../icons/links";
import "./dev-faceplates.css";

const nodes: { type: NodeType; label: string; ip?: string; hostname?: string }[] = [
  { type: "server", label: "pve-01", ip: "10.0.10.11" },
  { type: "vm", label: "docker-host", ip: "10.0.10.21" },
  { type: "container", label: "pihole", ip: "10.0.10.53" },
  { type: "switch", label: "usw-24-poe", ip: "10.0.1.2" },
  { type: "router", label: "opnsense", ip: "10.0.1.1" },
  { type: "ap", label: "unifi-u6-lite", ip: "10.0.1.7" },
  { type: "nas", label: "tank", hostname: "tank.lan" },
  { type: "iot", label: "garage-sensor" },
  { type: "service", label: "Jellyfin", ip: "10.0.10.30" },
];

const states: (FaceplateStatus | "none" | "selected")[] = [
  "ok",
  "warn",
  "down",
  "unknown",
  "none",
  "selected",
];

const links: { kind: LinkKind; text: string }[] = [
  { kind: "ethernet", text: "Wired copper or fibre between two ports." },
  { kind: "wifi", text: "Wireless client associated with an access point." },
  { kind: "vlan", text: "Tagged traffic carried over a shared trunk." },
  { kind: "virtual", text: "Software link between a host and its guests." },
];

export default function DevFaceplates() {
  return (
    <div className="dev-fp">
      <h1>Faceplates</h1>

      <section aria-labelledby="fp-types">
        <h2 id="fp-types">Node types</h2>
        <div className="dev-fp__grid">
          {nodes.map((n) => (
            <Faceplate key={n.type} {...n} />
          ))}
          <Faceplate type="server" label="edge-vps-01" agent />
          <Faceplate type="server" label="edge-vps-02" ip="203.0.113.5" agent status="ok" />
          <Faceplate
            type="service"
            label="grafana-dashboards-for-the-homelab-rack-and-all-network-gear"
            ip="10.0.10.40"
          />
        </div>
      </section>

      <section aria-labelledby="fp-states">
        <h2 id="fp-states">States</h2>
        <div className="dev-fp__grid">
          {states.map((s) => (
            <Faceplate
              key={s}
              type="server"
              label="pve-01"
              ip="10.0.10.11"
              status={s === "none" || s === "selected" ? undefined : s}
              selected={s === "selected"}
            />
          ))}
        </div>
      </section>

      <section aria-labelledby="fp-links">
        <h2 id="fp-links">Link kinds</h2>
        <ul className="dev-fp__links">
          {links.map(({ kind, text }) => {
            const G = linkGlyphs[kind];
            return (
              <li key={kind}>
                <G width={20} height={20} />
                <strong>{kind}</strong>
                <span>{text}</span>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
