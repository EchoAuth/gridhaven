import Faceplate from "../canvas/Faceplate";
import "../canvas/flow.css";
import { themeVars } from "../theme";
import type { Theme } from "../themes";

const SERVICES = [{ name: "smb", port: 445 }];

/** A miniature canvas drawn with the real faceplate and zone styles, scoped to one theme's tokens. */
export default function ThemePreview({ theme }: { theme: Theme }) {
  return (
    <div className="theme-preview" style={themeVars(theme)} data-pattern={theme.pattern} aria-hidden="true" {...{ inert: "" }}>
      <div className="theme-preview__scale">
        <div className="flow-zone theme-preview__zone">
          <div className="flow-zone__head">
            <span className="flow-zone__name">LAN</span>
          </div>
          <div className="theme-preview__row">
            <svg className="theme-preview__link" viewBox="0 0 100 10" preserveAspectRatio="none">
              <path d="M0 5 C 40 5 60 5 100 5" fill="none" stroke="var(--link-ethernet)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
            </svg>
            <Faceplate type="router" label="gw-01" ip="10.0.0.1" status="ok" />
            <Faceplate type="server" label="nas-01" ip="10.0.0.20" status="down" services={SERVICES} />
          </div>
        </div>
      </div>
    </div>
  );
}
