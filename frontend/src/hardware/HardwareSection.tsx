import { useCallback, useEffect, useState } from "react";
import { ApiError, getNodeSpecs } from "../api/client";
import type { NodeSpecs, StorageHealth } from "../api/types";
import { HEALTH_LABEL, KIND_LABEL, gbpsText, sizeText } from "./format";
import SpecSourceChip from "./SpecSourceChip";
import SpecsForm from "./SpecsForm";
import "./hardware.css";

type Phase =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; specs: NodeSpecs };

const isEmpty = (s: NodeSpecs): boolean =>
  s.cpu_model === null &&
  s.cpu_cores === null &&
  s.cpu_threads === null &&
  s.ram_installed_gb === null &&
  s.ram_slots_total === null &&
  s.ram_slots_free === null &&
  s.storage.length === 0 &&
  s.nics.length === 0;

const ramText = (s: NodeSpecs): string => {
  const parts: string[] = [];
  if (s.ram_installed_gb !== null) parts.push(`${s.ram_installed_gb} GB`);
  if (s.ram_slots_free !== null)
    parts.push(
      s.ram_slots_total !== null
        ? `${s.ram_slots_free} of ${s.ram_slots_total} slots free`
        : `${s.ram_slots_free} slots free`,
    );
  else if (s.ram_slots_total !== null) parts.push(`${s.ram_slots_total} slots`);
  return parts.join(", ");
};

function Health({ health }: { health: StorageHealth }) {
  return <span className={`hw__health hw__health--${health}`}>{HEALTH_LABEL[health]}</span>;
}

/** The device drawer's Hardware section: installed CPU, RAM, storage and NICs, editable. */
export default function HardwareSection({ nodeId, readOnly }: { nodeId: number; readOnly: boolean }) {
  const [phase, setPhase] = useState<Phase>({ status: "loading" });
  const [editing, setEditing] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let live = true;
    Promise.resolve()
      .then(() => getNodeSpecs(nodeId))
      .then((specs) => {
        if (!live) return;
        if (!specs || !Array.isArray(specs.storage) || !Array.isArray(specs.nics))
          throw new Error("Hardware unavailable");
        setPhase({ status: "ready", specs: { ...specs, sources: specs.sources ?? {} } });
      })
      .catch((e: unknown) => {
        if (live)
          setPhase({
            status: "error",
            message: e instanceof ApiError || e instanceof Error ? e.message : "Hardware unavailable",
          });
      });
    return () => {
      live = false;
    };
  }, [nodeId, version]);

  const retry = useCallback(() => {
    setPhase({ status: "loading" });
    setVersion((v) => v + 1);
  }, []);

  const hid = `hw-${nodeId}`;
  const specs = phase.status === "ready" ? phase.specs : null;
  const empty = specs ? isEmpty(specs) : false;

  const cell = (label: string, value: string, field: string, mono = false) => {
    if (!specs || value === "") return null;
    const src = specs.sources[field];
    return (
      <div className="hw__cell" key={label}>
        <dt>{label}</dt>
        <dd>
          <span className={mono ? "hw__mono" : "hw__num"}>{value}</span>
          {src && <SpecSourceChip source={src} />}
        </dd>
      </div>
    );
  };

  return (
    <section className="drawer__section hw" aria-labelledby={hid}>
      <div className="hw__head">
        <h4 className="drawer__h" id={hid}>
          Hardware
        </h4>
        {specs && !editing && !empty && !readOnly && (
          <button type="button" className="btn btn--secondary" onClick={() => setEditing(true)}>
            Edit
          </button>
        )}
      </div>

      {phase.status === "loading" && (
        <div className="hw__skeleton" role="status" aria-label="Loading hardware" />
      )}
      {phase.status === "error" && (
        <p className="hw__error" role="alert">
          <span>{phase.message}</span>
          <button type="button" className="btn btn--secondary" onClick={retry}>
            Retry
          </button>
        </p>
      )}

      {specs && editing && (
        <SpecsForm
          nodeId={nodeId}
          specs={specs}
          onSaved={(s) => {
            setPhase({ status: "ready", specs: s });
            setEditing(false);
          }}
          onCancel={() => setEditing(false)}
        />
      )}

      {specs && !editing && empty && (
        <p className="hw__empty">
          <span>No hardware recorded</span>
          {!readOnly && (
            <button type="button" className="btn btn--secondary" onClick={() => setEditing(true)}>
              Add specs
            </button>
          )}
        </p>
      )}

      {specs && !editing && !empty && (
        <>
          <dl className="hw__grid">
            {cell("CPU", specs.cpu_model ?? "", "cpu_model")}
            {cell(
              "Cores / threads",
              specs.cpu_cores !== null || specs.cpu_threads !== null
                ? `${specs.cpu_cores ?? "?"} / ${specs.cpu_threads ?? "?"}`
                : "",
              specs.sources.cpu_cores ? "cpu_cores" : "cpu_threads",
            )}
            {cell("RAM", ramText(specs), "ram_installed_gb")}
          </dl>
          {specs.storage.length > 0 && (
            <div>
              <p className="hw__sub">Storage</p>
              <ul className="hw__list">
                {specs.storage.map((r) => (
                  <li key={r.id} className="hw__row">
                    <span className="hw__row-name">{r.device}</span>
                    <span className="hw__row-meta">{KIND_LABEL[r.kind]}</span>
                    <span className="hw__num">{sizeText(r.size_gb)}</span>
                    <Health health={r.health} />
                    <SpecSourceChip source={r.source} />
                  </li>
                ))}
              </ul>
            </div>
          )}
          {specs.nics.length > 0 && (
            <div>
              <p className="hw__sub">Network cards</p>
              <ul className="hw__list">
                {specs.nics.map((r) => (
                  <li key={r.id} className="hw__row">
                    <span className="hw__row-name">{r.name}</span>
                    {r.mac && <span className="hw__mono hw__row-meta">{r.mac}</span>}
                    {r.speed_mbps ? <span className="hw__num">{gbpsText(r.speed_mbps)}</span> : null}
                    <SpecSourceChip source={r.source} />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}
