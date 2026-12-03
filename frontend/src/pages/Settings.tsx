import { useEffect, useRef } from "react";
import { useLocation } from "react-router";
import AgentsSection from "../settings/AgentsSection";
import AppearanceSection from "../settings/AppearanceSection";
import ShareSection from "../settings/ShareSection";
import SystemSection from "../settings/SystemSection";
import TokensSection from "../settings/TokensSection";
import "../settings/settings.css";

export default function Settings() {
  const location = useLocation();
  const state = location.state as { focusToken?: number; focusShare?: number; focusTheme?: number } | null;
  const focusToken = state?.focusToken;
  const focusTheme = state?.focusTheme;
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focusToken) nameRef.current?.focus();
  }, [focusToken]);

  useEffect(() => {
    if (!focusTheme) return;
    document.querySelector<HTMLElement>('.theme-grid [role="radio"][aria-checked="true"]')?.focus();
  }, [focusTheme]);

  return (
    <div className="settings">
      <div className="settings__col">
        <AppearanceSection />
        <TokensSection nameRef={nameRef} />
      </div>
      <div className="settings__col">
        <ShareSection focusKey={state?.focusShare} />
        <SystemSection />
      </div>
      <div className="settings__wide">
        <AgentsSection />
      </div>
    </div>
  );
}
