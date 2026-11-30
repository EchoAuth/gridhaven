import { useEffect, useRef } from "react";
import { useLocation } from "react-router";
import ShareSection from "../settings/ShareSection";
import SystemSection from "../settings/SystemSection";
import TokensSection from "../settings/TokensSection";
import "../settings/settings.css";

export default function Settings() {
  const location = useLocation();
  const state = location.state as { focusToken?: number; focusShare?: number } | null;
  const focusToken = state?.focusToken;
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focusToken) nameRef.current?.focus();
  }, [focusToken]);

  return (
    <div className="settings">
      <div className="settings__col">
        <TokensSection nameRef={nameRef} />
      </div>
      <div className="settings__col">
        <ShareSection focusKey={state?.focusShare} />
        <SystemSection />
      </div>
    </div>
  );
}
