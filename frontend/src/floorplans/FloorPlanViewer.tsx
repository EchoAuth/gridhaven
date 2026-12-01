import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Link } from "react-router";
import { api } from "../api/client";
import type { CheckState, FloorPin, FloorPlan, NodeType } from "../api/types";
import { RackIcon } from "../icons/nav";
import { ServerIcon, nodeIcons } from "../icons/nodes";
import { toFaceplateStatus } from "../live/statusMap";
import { nudge, toFraction, toPercent, type Point } from "./geometry";
import "./floorplans.css";

export interface DropTarget {
  node_id?: number;
  rack_id?: number;
}

export const PIN_MIME = "application/x-gridhaven-pin";

export function pinStatus(pin: FloorPin, live?: CheckState): { tone: "ok" | "down" | "unknown" | "none"; text: string } {
  const face = toFaceplateStatus(live ?? pin.status ?? undefined);
  if (face === "ok") return { tone: "ok", text: "up" };
  if (face === "down") return { tone: "down", text: "down" };
  if (face === "unknown" || face === "warn") return { tone: "unknown", text: "unknown" };
  return { tone: "none", text: "no checks" };
}

const pinName = (p: FloorPin) => p.label || p.target_label;

interface Props {
  plan: FloorPlan;
  base: string;
  readOnly: boolean;
  selectedId: number | null;
  /** Live node state, overriding the status the plan carries. */
  live?: Map<number, CheckState>;
  onSelect: (id: number | null) => void;
  /** Saves a new position; the viewer shows the draft until this settles. */
  onMove: (pin: FloorPin, at: Point) => Promise<unknown>;
  onDropTarget: (target: DropTarget, at: Point) => void;
  onRename: (pin: FloorPin, label: string) => Promise<unknown>;
  onRemove: (pin: FloorPin) => void;
}

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

export default function FloorPlanViewer({
  plan,
  base,
  readOnly,
  selectedId,
  live,
  onSelect,
  onMove,
  onDropTarget,
  onRename,
  onRemove,
}: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [imgFailed, setImgFailed] = useState(false);
  const [draft, setDraft] = useState<{ id: number } & Point | null>(null);
  const [over, setOver] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const dirty = useRef(false);
  const drag = useRef<{ id: number; sx: number; sy: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);

  const src = api.floorPlanImageUrl(plan);
  const w = plan.image_width ?? natural?.w;
  const h = plan.image_height ?? natural?.h;
  const selected = plan.pins.find((p) => p.id === selectedId) ?? null;

  const posOf = (p: FloorPin): Point => (draft && draft.id === p.id ? draft : p);

  function commit(pin: FloorPin) {
    if (!dirty.current || !draft || draft.id !== pin.id) return;
    dirty.current = false;
    const at = { x: draft.x, y: draft.y };
    void Promise.resolve(onMove(pin, at)).finally(() => setDraft(null));
  }

  function onKeyDown(e: KeyboardEvent, pin: FloorPin) {
    const dir = ARROWS[e.key];
    if (!dir || readOnly) return;
    e.preventDefault();
    onSelect(pin.id);
    dirty.current = true;
    setDraft((d) => {
      const cur = d && d.id === pin.id ? d : pin;
      return { id: pin.id, ...nudge(cur, dir[0], dir[1], e.shiftKey ? 0.05 : 0.01) };
    });
  }

  function onPointerDown(e: PointerEvent<HTMLButtonElement>, pin: FloorPin) {
    if (readOnly || e.button !== 0) return;
    drag.current = { id: pin.id, sx: e.clientX, sy: e.clientY, moved: false };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }

  function onPointerMove(e: PointerEvent<HTMLButtonElement>) {
    const d = drag.current;
    const rect = stageRef.current?.getBoundingClientRect();
    if (!d || !rect) return;
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 4) return;
    d.moved = true;
    setDraft({ id: d.id, ...toFraction(e.clientX, e.clientY, rect) });
  }

  function onPointerUp(e: PointerEvent<HTMLButtonElement>, pin: FloorPin) {
    const d = drag.current;
    drag.current = null;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    if (!d?.moved) return;
    suppressClick.current = true;
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return setDraft(null);
    const at = toFraction(e.clientX, e.clientY, rect);
    setDraft({ id: pin.id, ...at });
    void Promise.resolve(onMove(pin, at)).finally(() => setDraft(null));
  }

  function onDrop(e: React.DragEvent) {
    setOver(false);
    if (readOnly) return;
    e.preventDefault();
    const raw = e.dataTransfer.getData(PIN_MIME);
    const rect = stageRef.current?.getBoundingClientRect();
    if (!raw || !rect) return;
    try {
      const target = JSON.parse(raw) as DropTarget;
      onDropTarget(target, toFraction(e.clientX, e.clientY, rect));
    } catch {
      /* not one of ours */
    }
  }

  return (
    <div
      className="fp-viewer"
      onKeyDown={(e) => {
        if (e.key === "Escape" && selectedId !== null) {
          setRenaming(null);
          onSelect(null);
        }
      }}
    >
      <div className="fp-scroll">
        <div
          ref={stageRef}
          className={`fp-stage${over ? " is-over" : ""}`}
          style={w && h ? { aspectRatio: `${w} / ${h}` } : undefined}
          onDragOver={(e) => {
            if (readOnly) return;
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
        >
          {src && !imgFailed && (
            <img
              className="fp-img"
              src={src}
              alt={`Floor plan ${plan.name}`}
              draggable={false}
              onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
              onError={() => setImgFailed(true)}
            />
          )}
          {imgFailed && (
            <p className="fp-imgfail" role="status">
              The image could not be loaded. Reload the page or upload it again.
            </p>
          )}
          {!imgFailed &&
            plan.pins.map((p) => {
              const st = pinStatus(p, p.node_id !== null ? live?.get(p.node_id) : undefined);
              const Icon = p.target_type === "rack" ? RackIcon : (nodeIcons[p.node_type as NodeType] ?? ServerIcon);
              return (
                <button
                  key={p.id}
                  type="button"
                  className={`fp-pin${p.id === selectedId ? " is-selected" : ""}${draft?.id === p.id ? " is-dragging" : ""}`}
                  style={toPercent(posOf(p))}
                  aria-label={`${pinName(p)}, ${st.text}`}
                  aria-pressed={p.id === selectedId}
                  onClick={() => {
                    if (suppressClick.current) {
                      suppressClick.current = false;
                      return;
                    }
                    setRenaming(null);
                    onSelect(p.id === selectedId ? null : p.id);
                  }}
                  onKeyDown={(e) => onKeyDown(e, p)}
                  onKeyUp={(e) => ARROWS[e.key] && commit(p)}
                  onBlur={() => commit(p)}
                  onPointerDown={(e) => onPointerDown(e, p)}
                  onPointerMove={onPointerMove}
                  onPointerUp={(e) => onPointerUp(e, p)}
                  onPointerCancel={() => {
                    drag.current = null;
                    setDraft(null);
                  }}
                >
                  <Icon className="fp-pin__icon" />
                  <span className="fp-pin__label">{pinName(p)}</span>
                  <span className={`fp-dot fp-dot--${st.tone}`} aria-hidden="true" />
                </button>
              );
            })}
        </div>
      </div>

      {selected && (
        <div className="fp-pop" role="group" aria-label={`Actions for ${pinName(selected)}`}>
          <span className="fp-pop__name">
            {pinName(selected)}
            <span className="fp-pop__status">
              {pinStatus(selected, selected.node_id !== null ? live?.get(selected.node_id) : undefined).text}
            </span>
          </span>
          {selected.target_type === "node" && selected.node_id !== null && (
            <Link
              className="btn btn--secondary"
              to={`${base}/canvas/${plan.canvas_id}?node=${selected.node_id}`}
            >
              Open on map
            </Link>
          )}
          {selected.target_type === "rack" && selected.rack_id !== null && (
            <Link className="btn btn--secondary" to={`${base}/racks/${selected.rack_id}`}>
              Open rack
            </Link>
          )}
          {!readOnly && selected.target_type === "node" && renaming === null && (
            <button type="button" className="btn btn--secondary" onClick={() => setRenaming(selected.label)}>
              Edit label
            </button>
          )}
          {!readOnly && renaming !== null && (
            <form
              className="fp-pop__rename"
              onSubmit={(e) => {
                e.preventDefault();
                const label = renaming;
                setRenaming(null);
                void onRename(selected, label.trim());
              }}
            >
              <label>
                <span className="sr-only">Pin label</span>
                <input
                  className="mdialog__input"
                  value={renaming}
                  placeholder={selected.target_label}
                  maxLength={120}
                  autoFocus
                  onChange={(e) => setRenaming(e.target.value)}
                />
              </label>
              <button type="submit" className="btn btn--primary">
                Save label
              </button>
              <button type="button" className="btn btn--secondary" onClick={() => setRenaming(null)}>
                Cancel
              </button>
            </form>
          )}
          {!readOnly && (
            <button type="button" className="btn btn--secondary" onClick={() => onRemove(selected)}>
              Remove pin
            </button>
          )}
        </div>
      )}
    </div>
  );
}
