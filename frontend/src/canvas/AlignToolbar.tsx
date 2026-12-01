import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { NodeToolbar, Position } from "@xyflow/react";
import {
  AlignBottomIcon,
  AlignCenterIcon,
  AlignLeftIcon,
  AlignMiddleIcon,
  AlignRightIcon,
  AlignTopIcon,
  DistributeHIcon,
  DistributeVIcon,
} from "../icons/nav";
import type { AlignOp, DistributeOp } from "./align";
import "./flow.css";

type Action = { key: string; label: string; icon: ReactNode; group: "align" | "distribute"; run: () => void };

export const MIXED_ZONES = "Select devices in one zone";
export const NEED_THREE = "Select 3 or more";

export default function AlignToolbar({
  ids,
  mixed,
  onAlign,
  onDistribute,
}: {
  ids: string[];
  /** The selection spans more than one zone. */
  mixed: boolean;
  onAlign: (op: AlignOp) => void;
  onDistribute: (op: DistributeOp) => void;
}) {
  const [active, setActive] = useState(0);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const actions: Action[] = [
    { key: "left", label: "Align left", icon: <AlignLeftIcon />, group: "align", run: () => onAlign("left") },
    { key: "center", label: "Align center", icon: <AlignCenterIcon />, group: "align", run: () => onAlign("center") },
    { key: "right", label: "Align right", icon: <AlignRightIcon />, group: "align", run: () => onAlign("right") },
    { key: "top", label: "Align top", icon: <AlignTopIcon />, group: "align", run: () => onAlign("top") },
    { key: "middle", label: "Align middle", icon: <AlignMiddleIcon />, group: "align", run: () => onAlign("middle") },
    { key: "bottom", label: "Align bottom", icon: <AlignBottomIcon />, group: "align", run: () => onAlign("bottom") },
    {
      key: "dh",
      label: "Distribute horizontally",
      icon: <DistributeHIcon />,
      group: "distribute",
      run: () => onDistribute("horizontal"),
    },
    {
      key: "dv",
      label: "Distribute vertically",
      icon: <DistributeVIcon />,
      group: "distribute",
      run: () => onDistribute("vertical"),
    },
  ];

  const disabled = (a: Action) => mixed || (a.group === "distribute" && ids.length < 3);
  const titleOf = (a: Action) =>
    mixed ? MIXED_ZONES : a.group === "distribute" && ids.length < 3 ? NEED_THREE : a.label;

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const n = actions.length;
    let dir = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    let i = active;
    if (e.key === "Home") {
      i = -1;
      dir = 1;
    } else if (e.key === "End") {
      i = n;
      dir = -1;
    }
    if (!dir) return;
    e.preventDefault();
    for (let tries = 0; tries < n; tries++) {
      i = (i + dir + n) % n;
      if (!disabled(actions[i]!)) {
        setActive(i);
        refs.current[i]?.focus();
        return;
      }
    }
  };

  const rove = disabled(actions[active]!) ? actions.findIndex((a) => !disabled(a)) : active;

  return (
    <NodeToolbar nodeId={ids} position={Position.Top} isVisible={ids.length >= 2} offset={14}>
      <div
        className="align-toolbar nodrag nopan"
        role="toolbar"
        aria-label="Arrange selection"
        aria-orientation="horizontal"
        onKeyDown={onKeyDown}
      >
        {actions.map((a, i) => (
          <span key={a.key} className="align-toolbar__item">
            {a.group === "distribute" && actions[i - 1]?.group === "align" && (
              <span className="align-toolbar__divider" role="separator" aria-orientation="vertical" />
            )}
            <button
              ref={(el) => {
                refs.current[i] = el;
              }}
              type="button"
              className="align-toolbar__btn"
              aria-label={a.label}
              title={titleOf(a)}
              disabled={disabled(a)}
              tabIndex={i === rove ? 0 : -1}
              onFocus={() => setActive(i)}
              onClick={a.run}
            >
              {a.icon}
            </button>
          </span>
        ))}
      </div>
    </NodeToolbar>
  );
}
