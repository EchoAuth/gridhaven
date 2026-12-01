import { useRef, type KeyboardEvent } from "react";
import { useReadOnly } from "../auth/readOnly";
import { CheckIcon } from "../icons/nav";
import { setTheme, useThemeChoice, THEME_CHOICES, type ThemeChoice } from "../theme";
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
      {readOnly && <p className="muted small">Theme changes are disabled in the read-only view.</p>}
    </section>
  );
}
