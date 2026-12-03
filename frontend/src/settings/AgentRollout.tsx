import { useCallback, useEffect, useState } from "react";
import { api } from "../api/client";
import type { AgentRelease } from "../api/types";

const PRESETS = [10, 25, 50, 100];

const messageOf = (e: unknown) =>
  e instanceof Error ? e.message : "Something went wrong.";

function parse(draft: string): number | null {
  if (!/^\d{1,3}$/.test(draft.trim())) return null;
  const n = Number(draft);
  return n >= 0 && n <= 100 ? n : null;
}

type Load =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; release: AgentRelease };

export default function AgentRollout() {
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [draft, setDraft] = useState("100");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const fetchRelease = useCallback(() => {
    Promise.resolve(api.agentRelease())
      .then((release) => {
        if (!release || typeof release.rollout_pct !== "number")
          throw new Error("Unexpected response");
        setDraft(String(release.rollout_pct));
        setLoad({ status: "ready", release });
      })
      .catch((e) => setLoad({ status: "error", message: messageOf(e) }));
  }, []);

  useEffect(() => {
    fetchRelease();
  }, [fetchRelease]);

  if (load.status === "loading") {
    return (
      <div className="rollout" aria-busy="true" aria-label="Loading staged rollout">
        <span className="rollout__skel" aria-hidden="true" />
        <p className="rollout__help" aria-hidden="true" />
      </div>
    );
  }

  if (load.status === "error") {
    return (
      <div className="rollout">
        <div className="rollout__row">
          <span className="settings__error" role="alert">
            Could not load staged rollout: {load.message}
          </span>
          <button type="button" className="btn btn--secondary" onClick={() => {
              setLoad({ status: "loading" });
              fetchRelease();
            }}>
            Retry
          </button>
        </div>
      </div>
    );
  }

  const { release } = load;
  const value = parse(draft);
  const invalid = value === null;
  const changed = !invalid && value !== release.rollout_pct;

  const save = async () => {
    if (value === null) return;
    setSaving(true);
    setSaveError(null);
    try {
      const next = await api.setAgentRollout(value);
      setLoad({ status: "ready", release: next });
      setDraft(String(next.rollout_pct));
    } catch (e) {
      setSaveError(messageOf(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rollout">
      <form
        className="rollout__row"
        onSubmit={(e) => {
          e.preventDefault();
          if (changed && !saving) void save();
        }}
      >
        <label className="rollout__label" htmlFor="rollout-pct">
          Staged rollout
        </label>
        <span className="rollout__input">
          <input
            id="rollout-pct"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={draft}
            aria-invalid={invalid}
            aria-describedby={invalid ? "rollout-invalid" : "rollout-help"}
            onChange={(e) => setDraft(e.target.value)}
          />
          <span className="rollout__suffix" aria-hidden="true">
            %
          </span>
        </span>
        <div className="rollout__chips" role="group" aria-label="Rollout presets">
          {PRESETS.map((p) => (
            <button
              key={p}
              type="button"
              className="rollout__chip"
              aria-pressed={value === p}
              onClick={() => setDraft(String(p))}
            >
              {p}
            </button>
          ))}
        </div>
        <button
          type="submit"
          className="btn btn--primary"
          disabled={!changed || saving}
        >
          {saving ? "Saving" : "Save"}
        </button>
      </form>
      {invalid ? (
        <p id="rollout-invalid" className="rollout__msg">
          Enter a whole number from 0 to 100.
        </p>
      ) : (
        <p id="rollout-help" className="rollout__help">
          {release.rollout_pct === 0 && <strong>Updates paused. </strong>}
          Offered to <span className="num">{release.eligible}</span> of{" "}
          <span className="num">{release.outdated}</span> outdated agents
          {release.rollout_source === "env" &&
            ". Default from GRIDHAVEN_AGENT_ROLLOUT_PCT"}
        </p>
      )}
      {saveError && (
        <p className="rollout__msg" role="alert">
          {saveError}
        </p>
      )}
    </div>
  );
}
