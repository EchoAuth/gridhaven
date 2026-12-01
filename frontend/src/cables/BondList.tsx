import "./cables.css";
import { useState } from "react";
import { api } from "../api/client";
import type { Bond, Cable, Node } from "../api/types";
import BondForm, { MODE_LABELS } from "./BondForm";
import { cableView } from "./CableList";
import type { BondsState } from "./useBonds";

interface Props {
  node: Node;
  bonds: BondsState;
  cables: Cable[];
  readOnly: boolean;
  onRetry: () => void;
  onSelectPeer: (id: number) => void;
  /** Fired after a bond is renamed, changed or deleted. */
  onChanged: () => void;
}

export default function BondList({ node, bonds, cables, readOnly, onRetry, onSelectPeer, onChanged }: Props) {
  const [editing, setEditing] = useState<number | null>(null);
  const [confirming, setConfirming] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<unknown>, after?: () => void) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await fn();
      after?.();
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Request failed");
    } finally {
      setBusy(false);
    }
  };

  if (bonds.status === "loading")
    return (
      <div className="cables__skeleton" role="status" aria-label="Loading bonds">
        <div className="cables__skeleton-row" />
        <div className="cables__skeleton-row" />
      </div>
    );
  if (bonds.status === "error")
    return (
      <p className="cables__error" role="alert">
        <span>Bonds unavailable</span>
        <button type="button" className="btn btn--secondary" onClick={onRetry}>
          Retry
        </button>
      </p>
    );

  const mineList = bonds.data.filter((b) => b.a_node_id === node.id || b.b_node_id === node.id);
  if (mineList.length === 0)
    return (
      <p className="drawer__empty">
        {readOnly
          ? "No bonds"
          : "No bonds. Select two or more cables to the same device and choose Bond selected."}
      </p>
    );

  const cableById = new Map(cables.map((c) => [c.id, c]));

  return (
    <>
      <ul className="cables__list">
        {mineList.map((b: Bond) => {
          const peerId = b.a_node_id === node.id ? b.b_node_id : b.a_node_id;
          const members = b.cable_ids.flatMap((id) => {
            const c = cableById.get(id);
            return c ? [{ id, ...cableView(c, node.id) }] : [];
          });
          const peerLabel = members[0]?.peer.node_label ?? `Device ${peerId}`;
          const isEditing = editing === b.id;
          return (
            <li key={b.id} className="cables__item bonds__item">
              <div className="bonds__head">
                <span className="bonds__name" title={b.name}>
                  {b.name}
                </span>
                <span className="bonds__chip">{MODE_LABELS[b.mode]}</span>
                <button type="button" className="cables__peer" onClick={() => onSelectPeer(peerId)}>
                  {peerLabel}
                </button>
              </div>
              <ul className="bonds__members">
                {members.map((m) => (
                  <li key={m.id} className="bonds__member num">
                    <span className="bonds__ports">
                      {m.mine.port_key} {"↔"} {m.peer.port_key}
                    </span>
                    {isEditing && !readOnly && (
                      <button
                        type="button"
                        className="btn btn--secondary cables__btn"
                        disabled={busy}
                        title={b.cable_ids.length <= 2 ? "A bond needs 2 cables. Delete the bond instead." : undefined}
                        aria-label={`Remove ${m.mine.port_key} to ${m.peer.port_key} from ${b.name}`}
                        onClick={() => {
                          if (b.cable_ids.length <= 2) {
                            // Fewer than 2 members is not a bond: offer Delete instead.
                            setEditing(null);
                            setConfirming(b.id);
                            return;
                          }
                          void run(() =>
                            api.updateBond(b.id, { cable_ids: b.cable_ids.filter((id) => id !== m.id) }),
                          );
                        }}
                      >
                        Remove
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              {isEditing && !readOnly && (
                <BondForm
                  key={b.id}
                  bond={b}
                  onCancel={() => {
                    setEditing(null);
                    setError(null);
                  }}
                  onDone={() => {
                    setEditing(null);
                    onChanged();
                  }}
                />
              )}
              {!readOnly &&
                (confirming === b.id ? (
                  <span className="cables__confirm" role="group" aria-label="Confirm delete bond">
                    <span>Delete bond? Cables stay.</span>
                    <button
                      type="button"
                      className="btn btn--secondary cables__btn"
                      disabled={busy}
                      onClick={() => void run(() => api.deleteBond(b.id), () => setConfirming(null))}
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
                  !isEditing && (
                    <span className="bonds__actions">
                      <button
                        type="button"
                        className="btn btn--secondary cables__btn"
                        disabled={busy}
                        aria-label={`Edit bond ${b.name}`}
                        onClick={() => {
                          setError(null);
                          setEditing(b.id);
                        }}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn--secondary cables__btn"
                        disabled={busy}
                        aria-label={`Delete bond ${b.name}`}
                        onClick={() => {
                          setError(null);
                          setConfirming(b.id);
                        }}
                      >
                        Delete
                      </button>
                    </span>
                  )
                ))}
            </li>
          );
        })}
      </ul>
      {error && (
        <p role="alert" className="field__error">
          {error}
        </p>
      )}
    </>
  );
}
