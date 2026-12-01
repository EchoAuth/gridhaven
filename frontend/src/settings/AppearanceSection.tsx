import { useRef, useState, type KeyboardEvent } from "react";
import type { CanvasPattern, LinkStyle } from "../api/types";
import {
  PATTERN_CHOICES,
  getCanvasPattern,
  resolvePattern,
  setCanvasPattern,
  useCanvasPattern,
} from "../canvas/canvasPattern";
import {
  LINK_STYLE_CHOICES,
  getLinkStyle,
  setLinkStyle,
  useLinkStyle,
} from "../canvas/linkStyle";
import { useReadOnly } from "../auth/readOnly";
import { CheckIcon } from "../icons/nav";
import { resolveTheme, setTheme, useThemeChoice, THEME_CHOICES, type ThemeChoice } from "../theme";
import { DEFAULT_DARK, DEFAULT_LIGHT, THEMES, getThemeById } from "../themes";
import ThemePreview from "./ThemePreview";

function Preview({ choice }: { choice: ThemeChoice }) {
  if (choice !== "system") {
    const t = getThemeById(choice);
    return t ? <ThemePreview theme={t} /> : null;
  }
  const dark = getThemeById(DEFAULT_DARK);
  const light = getThemeById(DEFAULT_LIGHT);
  return (
    <div className="theme-split" aria-hidden="true">
      {dark && <ThemePreview theme={dark} />}
      {light && <ThemePreview theme={light} />}
    </div>
  );
}

function tag(choice: ThemeChoice): string | null {
  if (choice === "system") return null;
  const t = getThemeById(choice);
  if (!t) return null;
  return t.id === "slate-contrast" ? "AAA" : t.scheme === "dark" ? "Dark" : "Light";
}

const PATTERN_NAMES: Record<CanvasPattern, string> = {
  theme: "Theme default",
  dots: "Dots",
  grid: "Grid",
  lines: "Lines",
  none: "None",
};

function CanvasBackground({ themeChoice }: { themeChoice: ThemeChoice }) {
  const current = useCanvasPattern();
  const readOnly = useReadOnly();
  const [failed, setFailed] = useState<CanvasPattern | null>(null);
  const opts = useRef<(HTMLButtonElement | null)[]>([]);
  const resolved = resolvePattern("theme", resolveTheme(themeChoice));

  function save(next: CanvasPattern, prev: CanvasPattern) {
    setCanvasPattern(next)?.catch(() => {
      // Revert only if nothing newer was picked meanwhile.
      if (getCanvasPattern() === next) setCanvasPattern(prev, { sync: false });
      setFailed(next);
    });
  }

  function pick(i: number) {
    if (readOnly) return;
    const next = PATTERN_CHOICES[i];
    if (next === current) return;
    setFailed(null);
    save(next, current);
  }

  function retry(p: CanvasPattern) {
    setFailed(null);
    save(p, current);
  }

  function onKey(e: KeyboardEvent, i: number) {
    const last = PATTERN_CHOICES.length - 1;
    let next: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = i >= last ? 0 : i + 1;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = i <= 0 ? last : i - 1;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = last;
    if (next === null) return;
    e.preventDefault();
    if (readOnly) return;
    opts.current[next]?.focus();
    pick(next);
  }

  return (
    <div className="bg-group">
      <h3 id="canvas-bg-h" className="bg-group__title">
        Canvas background
      </h3>
      <div
        className="bg-options"
        role="radiogroup"
        aria-labelledby="canvas-bg-h"
        aria-disabled={readOnly || undefined}
      >
        {PATTERN_CHOICES.map((c, i) => {
          const checked = c === current;
          const name = c === "theme" ? `${PATTERN_NAMES[c]} (${resolved})` : PATTERN_NAMES[c];
          return (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={checked}
              aria-disabled={readOnly || undefined}
              tabIndex={checked ? 0 : -1}
              className="bg-option"
              ref={(el) => {
                opts.current[i] = el;
              }}
              onClick={() => pick(i)}
              onKeyDown={(e) => onKey(e, i)}
            >
              <span className="bg-swatch" data-pattern={c === "theme" ? resolved : c} aria-hidden="true" />
              <span className="bg-option__name">{name}</span>
            </button>
          );
        })}
      </div>
      {failed && (
        <p className="settings__error bg-group__error" role="alert">
          <span>Could not save background, retry</span>
          <button type="button" className="btn btn--secondary" onClick={() => retry(failed)}>
            Retry
          </button>
        </p>
      )}
      {readOnly && <p className="muted small">Background changes are disabled in the read-only view.</p>}
    </div>
  );
}

const LINK_STYLE_NAMES: Record<LinkStyle, string> = { curved: "Curved", orthogonal: "Orthogonal" };

function LinkStyleGroup() {
  const current = useLinkStyle();
  const readOnly = useReadOnly();
  const [failed, setFailed] = useState<LinkStyle | null>(null);
  const opts = useRef<(HTMLButtonElement | null)[]>([]);

  function save(next: LinkStyle, prev: LinkStyle) {
    setLinkStyle(next)?.catch(() => {
      // Revert only if nothing newer was picked meanwhile.
      if (getLinkStyle() === next) setLinkStyle(prev, { sync: false });
      setFailed(next);
    });
  }

  function pick(i: number) {
    if (readOnly) return;
    const next = LINK_STYLE_CHOICES[i];
    if (next === current) return;
    setFailed(null);
    save(next, current);
  }

  function onKey(e: KeyboardEvent, i: number) {
    const last = LINK_STYLE_CHOICES.length - 1;
    let next: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = i >= last ? 0 : i + 1;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = i <= 0 ? last : i - 1;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = last;
    if (next === null) return;
    e.preventDefault();
    if (readOnly) return;
    opts.current[next]?.focus();
    pick(next);
  }

  return (
    <div className="bg-group">
      <h3 id="link-style-h" className="bg-group__title">
        Link style
      </h3>
      <div
        className="bg-options"
        role="radiogroup"
        aria-labelledby="link-style-h"
        aria-disabled={readOnly || undefined}
      >
        {LINK_STYLE_CHOICES.map((c, i) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={c === current}
            aria-disabled={readOnly || undefined}
            tabIndex={c === current ? 0 : -1}
            className="bg-option"
            ref={(el) => {
              opts.current[i] = el;
            }}
            onClick={() => pick(i)}
            onKeyDown={(e) => onKey(e, i)}
          >
            <svg className="link-swatch" viewBox="0 0 40 28" aria-hidden="true">
              <path
                d={c === "curved" ? "M6,4 C6,16 34,12 34,24" : "M6,4 V9 Q6,14 11,14 H29 Q34,14 34,19 V24"}
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
              />
            </svg>
            <span className="bg-option__name">{LINK_STYLE_NAMES[c]}</span>
          </button>
        ))}
      </div>
      {failed && (
        <p className="settings__error bg-group__error" role="alert">
          <span>Could not save link style</span>
          <button type="button" className="btn btn--secondary" onClick={() => save(failed, current)}>
            Retry
          </button>
        </p>
      )}
      {readOnly && <p className="muted small">Link style changes are disabled in the read-only view.</p>}
    </div>
  );
}

export default function AppearanceSection() {
  const current = useThemeChoice();
  const readOnly = useReadOnly();
  const cards = useRef<(HTMLButtonElement | null)[]>([]);

  function pick(i: number) {
    if (readOnly) return;
    setTheme(THEME_CHOICES[i]);
  }

  function onKey(e: KeyboardEvent, i: number) {
    const last = THEME_CHOICES.length - 1;
    let next: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = i >= last ? 0 : i + 1;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = i <= 0 ? last : i - 1;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = last;
    if (next === null) return;
    e.preventDefault();
    if (readOnly) return;
    cards.current[next]?.focus();
    pick(next);
  }

  return (
    <section className="settings__panel" aria-labelledby="appearance-h">
      <h2 id="appearance-h" className="settings__title">
        Appearance
      </h2>
      <div className="theme-grid" role="radiogroup" aria-label="Theme">
        {THEME_CHOICES.map((c, i) => {
          const checked = c === current;
          const name = c === "system" ? "System" : (THEMES.find((t) => t.id === c)?.name ?? c);
          const t = tag(c);
          return (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={checked}
              aria-disabled={readOnly || undefined}
              tabIndex={checked ? 0 : -1}
              className="theme-card"
              ref={(el) => {
                cards.current[i] = el;
              }}
              onClick={() => pick(i)}
              onKeyDown={(e) => onKey(e, i)}
            >
              <Preview choice={c} />
              <span className="theme-card__meta">
                <span className="theme-card__name">{name}</span>
                {t && <span className="theme-card__tag">{t}</span>}
                {c === "system" && <span className="theme-card__tag">Follows your OS</span>}
                {checked && <CheckIcon className="theme-card__check" aria-hidden="true" />}
              </span>
            </button>
          );
        })}
      </div>
      <CanvasBackground themeChoice={current} />
      <LinkStyleGroup />
      {readOnly && <p className="muted small">Theme changes are disabled in the read-only view.</p>}
    </section>
  );
}
