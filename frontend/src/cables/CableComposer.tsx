import "./cables.css";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { ApiError, api } from "../api/client";
import type { Cable, CableCreate, CableSide, DeviceModel, Node } from "../api/types";
import FrontPanel from "../models/FrontPanel";
import { useModel, type ModelState } from "../models/useModel";

interface Props {
  node: Node;
  canvasId: number;
  nodes: Node[];
  cables: Cable[];
  onCreated: (cable: Cable) => void;
  onCancel: () => void;
}

interface Drag {
  x0: number;
  y0: number;
  x: number;
  y: number;
}

/** Keys of one device's ports that already carry a cable on `side`. */
function busyKeys(cables: Cable[], nodeId: number, side: CableSide): Set<string> {
  const out = new Set<string>();
  for (const c of cables)
    for (const e of [c.a, c.b]) if (e.node_id === nodeId && e.side === side) out.add(e.port_key);
  return out;
}

const endText = (label: string, key: string, side: CableSide, patch: boolean) =>
  `${label} ${key}${patch && side === "rear" ? " (rear)" : ""}`;

function SideToggle({ label, value, onChange }: { label: string; value: CableSide; onChange: (s: CableSide) => void }) {
  return (
    <div className="composer__side" role="group" aria-label={`Side of ${label}`}>
      {(["front", "rear"] as const).map((s) => (
        <button
          key={s}
          type="button"
          className="composer__side-btn"
          aria-pressed={value === s}
          onClick={() => onChange(s)}
        >
          {s === "front" ? "Front" : "Rear"}
        </button>
      ))}
    </div>
  );
}

function PanelSlot({
  state,
  retry,
  children,
}: {
  state: ModelState | null;
  retry: () => void;
  children: (m: DeviceModel) => React.ReactNode;
}) {
  if (!state || state.status === "loading")
    return <div className="drawer__panel-skeleton" role="status" aria-label="Loading front panel" />;
  if (state.status === "error")
    return (
      <p className="drawer__panel-error" role="alert">
        <span>Model unavailable</span>
        <button type="button" className="btn btn--secondary" onClick={retry}>
          Retry
        </button>
      </p>
    );
  return <>{children(state.model)}</>;
}

export default function CableComposer({ node, canvasId, nodes, cables, onCreated, onCancel }: Props) {
  const uid = useId();
  const [query, setQuery] = useState("");
  const [peerId, setPeerId] = useState<number | null>(null);
  const [aKey, setAKey] = useState<string | null>(null);
  const [bKey, setBKey] = useState<string | null>(null);
  const [aSide, setASide] = useState<CableSide>("front");
  const [bSide, setBSide] = useState<CableSide>("front");
  const [label, setLabel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragging = useRef(false);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const panelBRef = useRef<HTMLDivElement | null>(null);

  const peer = nodes.find((n) => n.id === peerId) ?? null;
  const modelA = useModel(node.model_slug);
  const modelB = useModel(peer?.model_slug);
  const patchA = modelA.state?.status === "ready" && modelA.state.model.kind === "patch_panel";
  const patchB = modelB.state?.status === "ready" && modelB.state.model.kind === "patch_panel";
  const sideA: CableSide = patchA ? aSide : "front";
  const sideB: CableSide = patchB ? bSide : "front";

  const candidates = useMemo(
    () => nodes.filter((n) => n.id !== node.id && !!n.model_slug),
    [nodes, node.id],
  );
  const options = useMemo(() => {
    const q = query.trim().toLowerCase();
    return candidates
      .filter((n) => !q || n.label.toLowerCase().includes(q) || n.ip.toLowerCase().includes(q))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [candidates, query]);

  const busyA = useMemo(() => busyKeys(cables, node.id, sideA), [cables, node.id, sideA]);
  const busyB = useMemo(
    () => (peer ? busyKeys(cables, peer.id, sideB) : new Set<string>()),
    [cables, peer, sideB],
  );

  const chooseB = (key: string) => {
    if (busyB.has(key)) return;
    setBKey(key);
    setError(null);
  };
  const chooseA = (key: string) => {
    if (busyA.has(key)) return;
    setAKey(key);
    setError(null);
  };

  const centre = (el: Element) => {
    const s = stageRef.current?.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2 - (s?.left ?? 0), y: r.top + r.height / 2 - (s?.top ?? 0) };
  };

  const startDrag = (key: string, e: PointerEvent) => {
    if (busyA.has(key)) return;
    chooseA(key);
    dragging.current = true;
    const c = centre(e.currentTarget);
    setDrag({ x0: c.x, y0: c.y, x: c.x, y: c.y });
    try {
      // Touch pointers are captured by the port they started on; release so the drop can land elsewhere.
      (e.target as Element).releasePointerCapture?.(e.pointerId);
    } catch {
      /* not captured */
    }
  };

  const stopDrag = () => {
    dragging.current = false;
    setDrag(null);
  };

  const isDragging = drag !== null;
  useEffect(() => {
    if (!isDragging) return;
    const move = (e: globalThis.PointerEvent) => {
      const s = stageRef.current?.getBoundingClientRect();
      setDrag((d) => (d ? { ...d, x: (e.clientX ?? 0) - (s?.left ?? 0), y: (e.clientY ?? 0) - (s?.top ?? 0) } : d));
    };
    const up = (e: globalThis.PointerEvent) => {
      if (!dragging.current) return;
      stopDrag();
      const at = document.elementFromPoint?.(e.clientX ?? 0, e.clientY ?? 0) ?? (e.target as Element | null);
      const hit = (at as Element | null)?.closest?.("[data-port-key]");
      const k = hit?.getAttribute("data-port-key");
      if (hit && k && panelBRef.current?.contains(hit)) chooseB(k);
    };
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") stopDrag();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", stopDrag);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", stopDrag);
      window.removeEventListener("keydown", key);
    };
    // chooseB closes over busyB, which only changes with the picked device.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDragging, busyB]);

  const pickPeer = (value: string) => {
    setPeerId(value ? Number(value) : null);
    setBKey(null);
    setBSide("front");
    setError(null);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    if (aKey || bKey || isDragging) {
      e.stopPropagation();
      stopDrag();
      setAKey(null);
      setBKey(null);
      setError(null);
    } else onCancel();
  };

  const setSide = (end: "a" | "b", s: CableSide) => {
    if (end === "a") {
      setASide(s);
      if (aKey && busyKeys(cables, node.id, s).has(aKey)) setAKey(null);
    } else {
      setBSide(s);
      if (bKey && peer && busyKeys(cables, peer.id, s).has(bKey)) setBKey(null);
    }
  };

  const submit = async () => {
    if (busy || !aKey || !bKey || !peer) return;
    const body: CableCreate = {
      a: { node_id: node.id, port_key: aKey, side: sideA },
      b: { node_id: peer.id, port_key: bKey, side: sideB },
    };
    const text = label.trim();
    if (text) body.label = text;
    setBusy(true);
    setError(null);
    try {
      onCreated(await api.createCable(canvasId, body));
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setError("Port already cabled");
      else setError(e instanceof Error && e.message ? e.message : "Request failed");
    } finally {
      setBusy(false);
    }
  };

  const ready = !!aKey && !!bKey && !!peer;

  return (
    <div className="composer" role="group" aria-label="Add cable" onKeyDown={onKeyDown}>
      {candidates.length === 0 ? (
        <>
          <p className="composer__note">No other device has a model. Assign one in Edit.</p>
          <div className="drawer__cable-actions">
            <button type="button" className="btn btn--secondary" onClick={onCancel}>
              Cancel
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="composer__stage" ref={stageRef}>
            <div className="composer__end" role="group" aria-label={`From ${node.label}`}>
              <div className="composer__end-head">
                <span className="composer__name">{node.label}</span>
                {patchA && <SideToggle label={node.label} value={sideA} onChange={(s) => setSide("a", s)} />}
              </div>
              <PanelSlot state={modelA.state} retry={modelA.retry}>
                {(m) => (
                  <FrontPanel
                    model={m}
                    compact
                    selectedKey={aKey ?? undefined}
                    busyKeys={busyA}
                    onPortClick={(_l, key) => chooseA(key)}
                    onPortPointerDown={startDrag}
                  />
                )}
              </PanelSlot>
            </div>

            <div className="composer__picker">
              <label className="field__label" htmlFor={`${uid}-q`}>
                Find device
              </label>
              <input
                id={`${uid}-q`}
                className="input"
                value={query}
                placeholder="Name or IP"
                onChange={(e) => setQuery(e.target.value)}
              />
              <label className="field__label" htmlFor={`${uid}-t`}>
                Cable to
              </label>
              <select
                id={`${uid}-t`}
                className="select"
                value={peerId ?? ""}
                onChange={(e) => pickPeer(e.target.value)}
              >
                <option value="">{options.length ? "Choose a device" : "No matching devices"}</option>
                {options.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.ip ? `${n.label} (${n.ip})` : n.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="composer__end" role="group" aria-label={peer ? `To ${peer.label}` : "To device"} ref={panelBRef}>
              {peer ? (
                <>
                  <div className="composer__end-head">
                    <span className="composer__name">{peer.label}</span>
                    {patchB && <SideToggle label={peer.label} value={sideB} onChange={(s) => setSide("b", s)} />}
                  </div>
                  <PanelSlot state={modelB.state} retry={modelB.retry}>
                    {(m) => (
                      <FrontPanel
                        model={m}
                        compact
                        selectedKey={bKey ?? undefined}
                        busyKeys={busyB}
                        onPortClick={(_l, key) => aKey && chooseB(key)}
                        onPortPointerUp={(key) => {
                          if (!dragging.current) return;
                          stopDrag();
                          chooseB(key);
                        }}
                      />
                    )}
                  </PanelSlot>
                </>
              ) : (
                <p className="composer__note composer__note--box">Pick a device to cable to</p>
              )}
            </div>

            <svg className="composer__line" aria-hidden="true" focusable="false">
              {drag && <line x1={drag.x0} y1={drag.y0} x2={drag.x} y2={drag.y} />}
            </svg>
          </div>

          <p className="composer__summary num" role="status">
            {ready
              ? `${endText(node.label, aKey, sideA, patchA)} -> ${endText(peer.label, bKey, sideB, patchB)}`
              : "Pick a port on each device. Drag or click one, then the other."}
          </p>

          <label className="field__label" htmlFor={`${uid}-l`}>
            Label
          </label>
          <input
            id={`${uid}-l`}
            className="input"
            value={label}
            maxLength={120}
            placeholder="Optional"
            onChange={(e) => setLabel(e.target.value)}
          />

          {error && (
            <p role="alert" className="field__error">
              {error}
            </p>
          )}
          <div className="drawer__cable-actions">
            <button
              type="button"
              className="btn btn--primary"
              disabled={busy || !ready}
              onClick={() => void submit()}
            >
              {busy ? "Creating..." : "Create cable"}
            </button>
            <button type="button" className="btn btn--secondary" onClick={onCancel}>
              Cancel
            </button>
          </div>
        </>
      )}
    </div>
  );
}
