import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import type { ShareState } from "../api/types";
import CopyField from "./CopyField";
import { formatAbsolute } from "./format";
import { messageOf } from "./TokensSection";

type Load =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; share: ShareState };

interface Props {
  focusKey?: number;
}

export default function ShareSection({ focusKey }: Props) {
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [url, setUrl] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [mutError, setMutError] = useState<string | null>(null);
  const actionRef = useRef<HTMLButtonElement>(null);

  const fetchShare = useCallback(() => {
    api.share
      .get()
      .then((share) => {
        if (!share || typeof share.enabled !== "boolean") throw new Error("Unexpected response");
        setLoad({ status: "ready", share });
      })
      .catch((e) => setLoad({ status: "error", message: messageOf(e) }));
  }, []);

  useEffect(() => {
    fetchShare();
  }, [fetchShare]);

  const retry = () => {
    setLoad({ status: "loading" });
    fetchShare();
  };

  useEffect(() => {
    if (focusKey && load.status === "ready") actionRef.current?.focus();
  }, [focusKey, load.status]);

  const enable = async () => {
    setMutError(null);
    setPending(true);
    try {
      const share = await api.share.enable();
      setLoad({ status: "ready", share: { enabled: true, created_at: share.created_at } });
      setUrl(share.key ? `${window.location.origin}/share/${share.key}` : null);
    } catch (e) {
      setMutError(messageOf(e));
    } finally {
      setPending(false);
    }
  };

  const rotate = () => {
    if (!window.confirm("Rotate the share key? The old link stops working immediately.")) return;
    void enable();
  };

  const disable = async () => {
    if (!window.confirm("Disable the share link? Anyone using it loses access immediately.")) return;
    setMutError(null);
    setPending(true);
    try {
      await api.share.disable();
      setLoad({ status: "ready", share: { enabled: false, created_at: null } });
      setUrl(null);
    } catch (e) {
      setMutError(messageOf(e));
    } finally {
      setPending(false);
    }
  };

  const share = load.status === "ready" ? load.share : null;

  return (
    <section className="settings__panel" aria-labelledby="share-h">
      <h2 id="share-h" className="settings__title">
        Share link
      </h2>
      <p className="muted small">A read-only view of your canvases and docs, no sign-in needed.</p>
      {load.status === "loading" && <p className="muted">Loading share link</p>}
      {load.status === "error" && (
        <div className="settings__error" role="alert">
          <span>{load.message}</span>{" "}
          <button type="button" className="btn btn--secondary" onClick={retry}>
            Retry
          </button>
        </div>
      )}
      {share && (
        <>
          <p>
            <span className={`pill pill--${share.enabled ? "ok" : "muted"}`}>
              <span className="pill__dot" aria-hidden="true" />
              {share.enabled ? "Enabled" : "Disabled"}
            </span>
            {share.enabled && share.created_at && (
              <span className="muted small num"> since {formatAbsolute(share.created_at)}</span>
            )}
          </p>
          <div aria-live="polite">
            {share.enabled &&
              (url ? (
                <>
                  <CopyField label="Share URL" value={url} />
                  <p className="muted small">Shown once</p>
                </>
              ) : (
                <p className="muted small">Link active. Rotate to get a new URL.</p>
              ))}
          </div>
          <div className="settings__inline">
            {share.enabled ? (
              <>
                <button
                  type="button"
                  className="btn btn--secondary"
                  ref={actionRef}
                  disabled={pending}
                  onClick={rotate}
                >
                  Rotate key
                </button>
                <button type="button" className="btn btn--danger" disabled={pending} onClick={disable}>
                  Disable
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn btn--primary"
                ref={actionRef}
                disabled={pending}
                onClick={enable}
              >
                Enable share link
              </button>
            )}
          </div>
        </>
      )}
      {mutError && (
        <p className="settings__error" role="alert">
          {mutError}
        </p>
      )}
    </section>
  );
}
