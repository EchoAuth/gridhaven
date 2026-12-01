import { Fragment, useId, useRef, useState, type KeyboardEvent } from "react";
import { Link } from "react-router";
import type { Rack, RackFace, RackUnit } from "../api/types";
import { useBasePath } from "../auth/readOnly";
import { Icon } from "../icons/Icon";
import { nodeIcons } from "../icons/nodes";
import { rows } from "./elevation";
import "./racks.css";

export const OverBudgetIcon = (p: React.SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <path d="M10 3l7.5 13h-15z" />
    <path d="M10 8.5v3.5M10 14.5v.01" />
  </Icon>
);

export function powerLabel(draw: number, budget: number | null): string {
  return budget === null ? `${draw} W, no budget set` : `${draw} W of ${budget} W`;
}

export function PowerBar({ rack }: { rack: Rack }) {
  const budget = rack.power_budget_w;
  const pct = budget && budget > 0 ? Math.min(100, (rack.power_draw_w / budget) * 100) : 0;
  return (
    <div className="rk-power">
      <div className="rk-power__row">
        <span className="rk-power__label num">{powerLabel(rack.power_draw_w, budget)}</span>
        {rack.power_over_budget && (
          <span className="rk-over">
            <OverBudgetIcon aria-hidden="true" />
            Over budget
          </span>
        )}
      </div>
      {budget !== null && (
        <div
          className={`rk-power__track${rack.power_over_budget ? " is-over" : ""}`}
          role="progressbar"
          aria-label="Power draw"
          aria-valuemin={0}
          aria-valuemax={budget}
          aria-valuenow={Math.min(rack.power_draw_w, budget)}
          aria-valuetext={powerLabel(rack.power_draw_w, budget)}
        >
          <span className="rk-power__fill" style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}

export interface ElevationProps {
  rack: Rack;
  face: RackFace;
  selectedId: number | null;
  /** The unit waiting for a target U (set by Move in the popover). */
  movingId: number | null;
  readOnly: boolean;
  onSelect: (id: number | null) => void;
  onMountAt: (u: number) => void;
  /** Move a unit so its bottom sits at `u`. */
  onMove: (unit: RackUnit, u: number) => void;
  onStartMove: (unit: RackUnit) => void;
  onChangeFace: (unit: RackUnit) => void;
  onSetDraw: (unit: RackUnit, watts: number | null) => void;
  onUnmount: (unit: RackUnit) => void;
}

function UnitPopover({
  unit,
  rack,
  readOnly,
  onClose,
  onStartMove,
  onChangeFace,
  onSetDraw,
  onUnmount,
}: {
  unit: RackUnit;
  rack: Rack;
  readOnly: boolean;
  onClose: () => void;
} & Pick<ElevationProps, "onStartMove" | "onChangeFace" | "onSetDraw" | "onUnmount">) {
  const base = useBasePath();
  const uid = useId();
  const [editing, setEditing] = useState(false);
  const [draw, setDraw] = useState(unit.power_draw_w === null ? "" : String(unit.power_draw_w));
  const ref = useRef<HTMLDivElement>(null);

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
    }
  }

  return (
    <div ref={ref} className="rk-pop" role="group" aria-label={`Actions for ${unit.node_label}`} onKeyDown={onKeyDown}>
      <Link className="btn btn--secondary" to={`${base}/canvas/${rack.canvas_id}?node=${unit.node_id}`}>
        Open on map
      </Link>
      {!readOnly && !editing && (
        <>
          <button type="button" className="btn btn--secondary" onClick={() => onStartMove(unit)}>
            Move
          </button>
          <button type="button" className="btn btn--secondary" onClick={() => onChangeFace(unit)}>
            Change face
          </button>
          <button type="button" className="btn btn--secondary" onClick={() => setEditing(true)}>
            Set draw
          </button>
          <button type="button" className="btn btn--secondary" onClick={() => onUnmount(unit)}>
            Unmount
          </button>
        </>
      )}
      {!readOnly && editing && (
        <form
          className="rk-pop__draw"
          onSubmit={(e) => {
            e.preventDefault();
            const t = draw.trim();
            const n = t === "" ? null : Number(t);
            if (n !== null && (!Number.isFinite(n) || n < 0)) return;
            onSetDraw(unit, n);
            setEditing(false);
          }}
        >
          <label htmlFor={`${uid}-w`} className="rk-pop__lbl">
            Power draw (W)
          </label>
          <input
            id={`${uid}-w`}
            className="mdialog__input num"
            type="number"
            min={0}
            step="any"
            value={draw}
            autoFocus
            onChange={(e) => setDraw(e.target.value)}
          />
          <button type="submit" className="btn btn--primary">
            Save draw
          </button>
          <button type="button" className="btn btn--secondary" onClick={() => setEditing(false)}>
            Cancel
          </button>
        </form>
      )}
    </div>
  );
}

/** Front or rear U elevation: U1 at the bottom, devices spanning their rows, empty Us as buttons. */
export default function RackElevation(props: ElevationProps) {
  const { rack, face, selectedId, movingId, readOnly, onSelect, onMountAt, onMove } = props;
  const [dragId, setDragId] = useState<number | null>(null);
  const list = rows(rack, face);
  const empty = rack.units.every((u) => u.face !== face);

  function onUnitKey(e: KeyboardEvent, unit: RackUnit) {
    if (readOnly) return;
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      onMove(unit, unit.position_u + (e.key === "ArrowUp" ? 1 : -1));
    } else if (e.key === "Escape") {
      onSelect(null);
    }
  }

  return (
    <div className="rk-elev" data-face={face}>
      {empty && !readOnly && <p className="rk-hint">Pick a U to mount a device</p>}
      <div className="rk-grid" role="group" aria-label={`${rack.name}, ${face} elevation`}>
        {list.map((r, i) => {
          const row = i + 1;
          return (
            <Fragment key={r.u}>
              <span className="rk-u num" style={{ gridRow: row }} aria-hidden="true">
                {r.u}
              </span>
              {!r.unit &&
                (readOnly ? (
                  <div className="rk-slot rk-slot--static" style={{ gridRow: row }} />
                ) : (
                  <button
                    type="button"
                    className={`rk-slot${movingId !== null ? " is-target" : ""}`}
                    style={{ gridRow: row }}
                    aria-label={movingId !== null ? `Move to U${r.u}` : `Mount at U${r.u}`}
                    onClick={() => {
                      if (movingId !== null) {
                        const u = rack.units.find((x) => x.id === movingId);
                        if (u) onMove(u, r.u);
                      } else onMountAt(r.u);
                    }}
                    onDragOver={(e) => dragId !== null && e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const u = rack.units.find((x) => x.id === dragId);
                      setDragId(null);
                      if (u) onMove(u, r.u);
                    }}
                  />
                ))}
            </Fragment>
          );
        })}
        {rack.units
          .filter((u) => u.face === face)
          .map((unit) => {
            const Ico = nodeIcons[unit.node_type];
            const selected = unit.id === selectedId;
            const top = unit.position_u + unit.height_u - 1;
            return (
              <div
                key={unit.id}
                className={`rk-unit${selected ? " is-selected" : ""}${unit.id === movingId ? " is-moving" : ""}`}
                style={{ gridRow: `${rack.height_u - top + 1} / span ${unit.height_u}` }}
              >
                <button
                  type="button"
                  className="rk-unit__btn"
                  aria-pressed={selected}
                  aria-label={`${unit.node_label}, ${unit.height_u}U at U${unit.position_u}`}
                  draggable={!readOnly}
                  onDragStart={() => setDragId(unit.id)}
                  onDragEnd={() => setDragId(null)}
                  onClick={() => onSelect(selected ? null : unit.id)}
                  onKeyDown={(e) => onUnitKey(e, unit)}
                >
                  {Ico && <Ico className="rk-unit__icon" aria-hidden="true" />}
                  <span className="rk-unit__label">{unit.node_label}</span>
                  <span className="rk-unit__meta num">
                    {unit.height_u}U{unit.power_draw_w !== null ? ` · ${unit.power_draw_w} W` : ""}
                  </span>
                </button>
                {selected && (
                  <UnitPopover
                    unit={unit}
                    rack={rack}
                    readOnly={readOnly}
                    onClose={() => onSelect(null)}
                    onStartMove={props.onStartMove}
                    onChangeFace={props.onChangeFace}
                    onSetDraw={props.onSetDraw}
                    onUnmount={props.onUnmount}
                  />
                )}
              </div>
            );
          })}
      </div>
    </div>
  );
}
