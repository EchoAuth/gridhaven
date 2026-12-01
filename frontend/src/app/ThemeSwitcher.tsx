import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { api } from "../api/client";
import { useReadOnly } from "../auth/readOnly";
import { CheckIcon, ThemeIcon } from "../icons/nav";
import { DEFAULT_DARK, DEFAULT_LIGHT, getThemeById } from "../themes";
import { THEME_CHOICES, setTheme, useThemeChoice, type ThemeChoice } from "../theme";
import "./theme-switcher.css";

const NOTE_MS = 4000;

export function themeLabel(choice: ThemeChoice): string {
  return choice === "system" ? "System" : (getThemeById(choice)?.name ?? choice);
}

function Swatches({ choice }: { choice: ThemeChoice }) {
  const keys = ["g-main", "action", "ok"] as const;
  const dark = getThemeById(DEFAULT_DARK)?.tokens;
  const light = getThemeById(DEFAULT_LIGHT)?.tokens;
  const own = choice === "system" ? null : getThemeById(choice)?.tokens;
  return (
    <span className="theme-sw" aria-hidden="true">
      {keys.map((k) => (
        <span
          key={k}
          className="theme-sw__chip"
          style={{
            background:
              own || !dark || !light
                ? own?.[k]
                : `linear-gradient(90deg, ${dark[k]} 50%, ${light[k]} 50%)`,
          }}
        />
      ))}
    </span>
  );
}

export default function ThemeSwitcher() {
  const readOnly = useReadOnly();
  const current = useThemeChoice();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const noteTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const menuId = useId();

  useEffect(() => () => clearTimeout(noteTimer.current), []);

  const close = useCallback((restore: boolean) => {
    setOpen(false);
    if (restore) button.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    const idx = Math.max(0, THEME_CHOICES.indexOf(current));
    items.current[idx]?.focus();
    const onDown = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
    // Focus only when the menu opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function choose(choice: ThemeChoice) {
    setTheme(choice, { sync: false });
    if (readOnly) return;
    api.settings.putUi({ theme: choice }).then(
      () => setNote(false),
      () => {
        setNote(true);
        clearTimeout(noteTimer.current);
        noteTimer.current = setTimeout(() => setNote(false), NOTE_MS);
      },
    );
  }

  function onMenuKey(e: KeyboardEvent) {
    const at = items.current.findIndex((el) => el === document.activeElement);
    const last = THEME_CHOICES.length - 1;
    let next: number | null = null;
    if (e.key === "ArrowDown") next = at < 0 || at >= last ? 0 : at + 1;
    else if (e.key === "ArrowUp") next = at <= 0 ? last : at - 1;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = last;
    else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close(true);
      return;
    } else if (e.key === "Tab") {
      setOpen(false);
      return;
    }
    if (next !== null) {
      e.preventDefault();
      items.current[next]?.focus();
    }
  }

  return (
    <div className="theme-switcher" ref={root}>
      <button
        type="button"
        ref={button}
        className="icon-btn"
        aria-label="Theme"
        title="Theme"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        <ThemeIcon />
      </button>
      {open && (
        <div className="theme-menu" id={menuId} role="menu" aria-label="Theme" onKeyDown={onMenuKey}>
          {THEME_CHOICES.map((c, i) => (
            <button
              key={c}
              type="button"
              role="menuitemradio"
              aria-checked={c === current}
              tabIndex={-1}
              className="theme-menu__item"
              ref={(el) => {
                items.current[i] = el;
              }}
              onClick={() => choose(c)}
            >
              <Swatches choice={c} />
              <span className="theme-menu__name">{themeLabel(c)}</span>
              <span className="theme-menu__check">{c === current && <CheckIcon />}</span>
            </button>
          ))}
          {note && (
            <p className="theme-menu__note" role="status">
              Not saved to server
            </p>
          )}
        </div>
      )}
    </div>
  );
}
