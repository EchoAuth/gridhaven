import type { DeviceModel, PortType } from "../api/types";
import { panelLayout, type PanelPort } from "./panelLayout";
import "./front-panel.css";

export type PortState = "known" | "unidentified" | "nolink";

interface FrontPanelProps {
  model: DeviceModel;
  states?: Record<string, PortState>;
  compact?: boolean;
  /** Keyed by "<group>:<number>"; wins over `states` because labels can repeat across groups. */
  stateByKey?: Record<string, PortState>;
  selectedKey?: string;
  onPortClick?: (label: string, key: string) => void;
  /** Drag cabling: fired on pointerdown / pointerup over a port. */
  onPortPointerDown?: (key: string, e: React.PointerEvent) => void;
  onPortPointerUp?: (key: string, e: React.PointerEvent) => void;
  /** "<group>:<number>" keys already cabled; shown dotted and not a valid drop target. */
  busyKeys?: Set<string>;
}

export const TYPE_NAMES: Record<PortType, string> = {
  rj45: "RJ45",
  sfp: "SFP",
  sfp_plus: "SFP+",
  sfp28: "SFP28",
  qsfp: "QSFP",
  console: "Console",
  mgmt: "Mgmt",
  usb: "USB",
};

const STATE_WORD: Record<PortState, string> = {
  known: "known device",
  unidentified: "unidentified device",
  nolink: "no link",
};

export const speedText = (mbps: number | null): string => {
  if (!mbps) return "";
  if (mbps >= 1000) return `${mbps / 1000}G`;
  return `${mbps}M`;
};

const isCage = (t: PortType) => t === "sfp" || t === "sfp_plus" || t === "sfp28" || t === "qsfp";

/** "24 x RJ45 1G, 2 x SFP+ 10G, PoE on 24" */
export function panelSummary(model: DeviceModel): string {
  const order: string[] = [];
  const tally = new Map<string, number>();
  let poe = 0;
  for (const p of model.ports) {
    const key = [TYPE_NAMES[p.type], speedText(p.speed_mbps)].filter(Boolean).join(" ");
    if (!tally.has(key)) order.push(key);
    tally.set(key, (tally.get(key) ?? 0) + 1);
    if (p.poe) poe += 1;
  }
  const parts = order.map((k) => `${tally.get(k)} x ${k}`);
  if (poe > 0) parts.push(`PoE on ${poe}`);
  return parts.join(", ") || "No ports";
}

const BOLT = "M2.5 0L0 4.6h2L1.4 8 4.2 3.2H2.1z";

function portTitle(model: DeviceModel, port: PanelPort, state: PortState): string {
  const src = model.ports.find((p) => p.label === port.label && p.group === port.group);
  const kind = [TYPE_NAMES[port.type], speedText(src?.speed_mbps ?? null)].filter(Boolean).join(" ");
  return ["Port " + port.label, kind, port.poe ? "PoE" : "", STATE_WORD[state]].filter(Boolean).join(" - ");
}

function Shape({ port }: { port: PanelPort }) {
  const { w, h, type } = port;
  if (isCage(type)) {
    return (
      <>
        <rect className="fp-shape" width={w} height={h} rx={3} />
        <path className="fp-slot" d={`M4 ${h / 2}H${w - 4}`} />
      </>
    );
  }
  const nx = (w - 7) / 2;
  const d = `M0 0H${w}V${h}H${nx + 7}V${h - 3}H${nx}V${h}H0Z`;
  return <path className="fp-shape" d={d} />;
}

export default function FrontPanel({
  model,
  states,
  stateByKey,
  selectedKey,
  compact,
  onPortClick,
  onPortPointerDown,
  onPortPointerUp,
  busyKeys,
}: FrontPanelProps) {
  const layout = panelLayout(model);
  const stacked = layout.ports.some((p) => p.labelY > p.y);
  return (
    <div className="front-panel">
      <div className="front-panel__scroll" tabIndex={0} role="group" aria-label="Front panel, scrolls sideways">
        <svg
          className="front-panel__svg"
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          width={layout.width}
          height={layout.height}
          role="img"
          aria-label={panelSummary(model)}
        >
          <rect className="fp-chassis" x={0.5} y={0.5} width={layout.width - 1} height={layout.height - 1} rx={4} />
          {layout.ports.map((p) => {
            const key = `${p.group}:${p.number}`;
            const state = stateByKey?.[key] ?? states?.[p.label] ?? "nolink";
            const selected = selectedKey === key;
            const interactive = onPortClick !== undefined;
            const cabled = busyKeys?.has(key) ?? false;
            const draggable = onPortPointerDown !== undefined || onPortPointerUp !== undefined;
            const above = p.labelY < p.y;
            const bolt = p.poe
              ? above && stacked
                ? { x: p.x + p.w - 4, y: p.y - 10 }
                : { x: p.x + p.w / 2 - 2, y: above ? p.y + p.h + 2 : p.labelY + 2 }
              : null;
            return (
              <g
                key={`${p.group}:${p.label}`}
                className={`fp-port fp-port--${state}${interactive ? " fp-port--click" : ""}${selected ? " fp-port--selected" : ""}${cabled ? " fp-port--cabled" : ""}${draggable ? " fp-port--drag" : ""}`}
                data-state={state}
                data-port-key={key}
                data-port={p.label}
                data-key={key}
                onPointerDown={onPortPointerDown ? (e) => onPortPointerDown(key, e) : undefined}
                onPointerUp={onPortPointerUp ? (e) => onPortPointerUp(key, e) : undefined}
                {...(interactive
                  ? {
                      role: "button",
                      tabIndex: 0,
                      "aria-label": portTitle(model, p, state),
                      "aria-pressed": selected,
                      onClick: () => onPortClick(p.label, key),
                      onKeyDown: (e: React.KeyboardEvent) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onPortClick(p.label, key);
                        }
                      },
                    }
                  : {})}
              >
                <title>{portTitle(model, p, state)}</title>
                <g transform={`translate(${p.x} ${p.y})`}>
                  <g strokeDasharray={state === "unidentified" ? "3 2" : undefined}>
                    <Shape port={p} />
                  </g>
                </g>
                <text className="fp-num" x={p.x + p.w / 2} y={p.labelY} textAnchor="middle">
                  {p.label}
                </text>
                {bolt && <path className="fp-poe" d={BOLT} transform={`translate(${bolt.x} ${bolt.y})`} />}
              </g>
            );
          })}
        </svg>
      </div>
      {!compact && (
        <ul className="front-panel__legend" aria-label="Legend">
          <li>
            <svg width="14" height="10" aria-hidden="true">
              <rect className="fp-key fp-key--known" x="0.5" y="0.5" width="13" height="9" rx="1.5" />
            </svg>
            Known device
          </li>
          <li>
            <svg width="14" height="10" aria-hidden="true">
              <rect
                className="fp-key fp-key--unidentified"
                x="0.5"
                y="0.5"
                width="13"
                height="9"
                rx="1.5"
                strokeDasharray="3 2"
              />
            </svg>
            Unidentified
          </li>
          <li>
            <svg width="14" height="10" aria-hidden="true">
              <rect className="fp-key fp-key--nolink" x="0.5" y="0.5" width="13" height="9" rx="1.5" />
            </svg>
            No link
          </li>
          <li>
            <svg width="8" height="10" aria-hidden="true">
              <path className="fp-poe" d={BOLT} transform="translate(2 1)" />
            </svg>
            PoE
          </li>
        </ul>
      )}
    </div>
  );
}
