import "./cables.css";
import { useId, useState } from "react";
import { api } from "../api/client";
import type { Bond, Cable, Node } from "../api/types";
import BondForm from "./BondForm";
import type { CablesState } from "./useCables";

interface Props {
  node: Node;
  state: CablesState;
  readOnly: boolean;
  onRetry: () => void;
  onSelectPeer: (id: number) => void;
  onDeleted: () => void;
  /** Needed for bonding: the canvas, the known bonds (for the "in <name>" chip) and a refresh hook. */
  canvasId?: number;
  bonds?: Bond[];
  onBonded?: () => void;
}

/** One cable as seen from `nodeId`: own port, peer node and peer port. */
export function cableView(c: Cable, nodeId: number) {
  const mine = c.a.node_id === nodeId ? c.a : c.b;
  const peer = mine === c.a ? c.b : c.a;
  return { mine, peer };
}

export default function CableList({ node, state, readOnly, onRetry, onSelectPeer, onDeleted, canvasId, bonds, onBonded }: Props) {
  const uid = useId();
  const [selected, setSelected] = useState<number[]>([]);
  const [bonding, setBonding] = useState(false);
  const [confirming, setConfirming] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const remove = async (id: number) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.deleteCable(id);
      setConfirming(null);
      onDeleted();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Request failed");
    } finally {
      setBusy(false);
    }
  };

  if (state.status === "loading")
    return (
      <div className="cables__skeleton" role="status" aria-label="Loading cables">
        <div className="cables__skeleton-row" />
        <div className="cables__skeleton-row" />
      </div>
    );
  if (state.status === "error")
    return (
      <p className="cables__error" role="alert">
        <span>Cables unavailable</span>
        <button type="button" className="btn btn--secondary" onClick={onRetry}>
          Retry
        </button>
      </p>
    );

  const mineList = state.data.filter((c) => c.a.node_id === node.id || c.b.node_id === node.id);
  if (mineList.length === 0)
    return (
      <p className="drawer__empty">
        {readOnly ? "No cables" : "No cables yet. Use Add cable to connect a port."}
      </p>
    );

  const canBond = !readOnly && canvasId !== undefined;
  const chosen = mineList.filter((c) => selected.includes(c.id));
  let reason = "";
  if (chosen.length < 2) reason = "Select 2 or more cables to bond.";
  else if (chosen.some((c) => c.bond_id != null)) reason = "A selected cable is already in a bond.";
  else if (new Set(chosen.map((c) => cableView(c, node.id).peer.node_id)).size > 1)
    reason = "Selected cables must go to the same device.";
  const bondNames = new Map((bonds ?? []).map((b) => [b.id, b.name]));
  const toggle = (id: number) => {
    setBonding(false);
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  };

  return (
    <>
      <ul className="cables__list">
        {mineList.map((c) => {
          const { mine, peer } = cableView(c, node.id);
          const sideTag = (s: string) => (s === "rear" ? " (rear)" : "");
          return (
            <li key={c.id} className="cables__item">
              {canBond && c.bond_id == null && (
                <input
                  type="checkbox"
                  className="cables__check"
                  checked={selected.includes(c.id)}
                  onChange={() => toggle(c.id)}
                  aria-label={`Select cable ${mine.port_key} to ${peer.node_label} ${peer.port_key}`}
                />
              )}
              <span className="cables__path num">
                <span>
                  {mine.port_key}
                  {sideTag(mine.side)}
                </span>
                {" "}
                <span className="cables__arrow">{"->"}</span>{" "}
                {peer.node_id === node.id ? (
                  <span>{peer.node_label}</span>
                ) : (
                  <button
                    type="button"
                    className="cables__peer"
                    onClick={() => onSelectPeer(peer.node_id)}
                  >
                    {peer.node_label}
                  </button>
                )}{" "}
                <span>
                  {peer.port_key}
                  {sideTag(peer.side)}
                </span>
              </span>
              {c.bond_id != null && (
                <span
                  className="bonds__chip"
                  title={`in ${bondNames.get(c.bond_id) ?? "bond"}`}
                >
                  in {bondNames.get(c.bond_id) ?? "bond"}
                </span>
              )}
              {c.label && <span className="cables__label">{c.label}</span>}
              {!readOnly &&
                (confirming === c.id ? (
                  <span className="cables__confirm" role="group" aria-label="Confirm delete">
                    <span>Delete cable?</span>
                    <button
                      type="button"
                      className="btn btn--secondary cables__btn"
                      disabled={busy}
                      onClick={() => void remove(c.id)}
                    >
                      Yes
                    </button>
                    <button
                      type="button"
                      className="btn btn--secondary cables__btn"
                      disabled={busy}
                      onClick={() => setConfirming(null)}
                    >
                      No
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    className="btn btn--secondary cables__btn"
                    aria-label={`Delete cable ${mine.port_key} to ${peer.node_label} ${peer.port_key}`}
                    onClick={() => {
                      setError(null);
                      setConfirming(c.id);
                    }}
                  >
                    Delete
                  </button>
                ))}
            </li>
          );
        })}
      </ul>
      {canBond && (
        <div className="bonds__bar">
          <button
            type="button"
            className="btn btn--secondary"
            disabled={reason !== ""}
            aria-describedby={reason ? `${uid}-why` : undefined}
            aria-expanded={bonding}
            onClick={() => setBonding((v) => !v)}
          >
            Bond selected ({chosen.length})
          </button>
          {reason && chosen.length > 0 && (
            <span id={`${uid}-why`} className="bonds__why">
              {reason}
            </span>
          )}
          {reason && chosen.length === 0 && (
            <span id={`${uid}-why`} className="sr-only">
              {reason}
            </span>
          )}
        </div>
      )}
      {canBond && bonding && reason === "" && (
        <BondForm
          canvasId={canvasId}
          cableIds={chosen.map((c) => c.id)}
          onCancel={() => setBonding(false)}
          onDone={() => {
            setBonding(false);
            setSelected([]);
            onBonded?.();
          }}
        />
      )}
      {error && (
        <p role="alert" className="field__error">
          {error}
        </p>
      )}
    </>
  );
}
