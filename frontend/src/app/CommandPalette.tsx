import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { Command } from "./commands";
import { rank } from "./fuzzy";
import "./palette.css";

const GROUPS: Command["group"][] = ["Navigate", "Canvas", "Devices", "Docs", "App"];

export default function CommandPalette({
  commands,
  notice,
  onClose,
}: {
  commands: Command[];
  notice: string | null;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const uid = useId();
  const listId = `${uid}-list`;
  const opener = useRef<Element | null>(document.activeElement);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    const from = opener.current;
    return () => {
      const now = document.activeElement;
      if ((!now || now === document.body) && from instanceof HTMLElement && from.isConnected) from.focus();
    };
  }, []);

  const shown = useMemo(() => {
    const ranked = rank(query, commands, (c) => (c.keywords?.length ? `${c.label} ${c.keywords.join(" ")}` : c.label));
    return GROUPS.flatMap((g) => ranked.filter((c) => c.group === g));
  }, [query, commands]);

  const index = shown.length ? Math.min(active, shown.length - 1) : -1;
  const optId = (i: number) => `${uid}-opt-${i}`;

  useEffect(() => {
    if (index >= 0) document.getElementById(optId(index))?.scrollIntoView?.({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  function run(c: Command) {
    onClose();
    c.run();
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!shown.length) return;
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((index + step + shown.length) % shown.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (index >= 0) run(shown[index]);
    } else if (e.key === "Tab") {
      e.preventDefault();
    }
  }

  let n = 0;
  const q = query.trim();
  return (
    <div
      className="palette-scrim"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="palette"
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onKeyDown={onKeyDown}
      >
        <input
          ref={inputRef}
          className="palette__input"
          type="text"
          role="combobox"
          aria-label="Search commands"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={index >= 0 ? optId(index) : undefined}
          aria-autocomplete="list"
          autoComplete="off"
          spellCheck={false}
          placeholder="Type a command"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
        />
        <ul className="palette__list" role="listbox" id={listId} aria-label="Commands" ref={listRef}>
          {shown.length === 0 && q && (
            <li role="presentation" className="palette__empty">
              No commands match &ldquo;{q}&rdquo;
            </li>
          )}
          {GROUPS.map((g) => {
            const items = shown.filter((c) => c.group === g);
            if (!items.length) return null;
            const gid = `${uid}-g-${g}`;
            return (
              <li role="presentation" key={g}>
                <ul role="group" aria-labelledby={gid} className="palette__group">
                  <li role="presentation" id={gid} className="palette__heading">
                    {g}
                  </li>
                  {items.map((c) => {
                    const i = n++;
                    return (
                      <li
                        key={c.id}
                        id={optId(i)}
                        role="option"
                        aria-selected={i === index}
                        className="palette__row"
                        onMouseMove={() => i !== index && setActive(i)}
                        onClick={() => run(c)}
                      >
                        <span className="palette__label">{c.label}</span>
                        {c.hint && <kbd className="kbd">{c.hint}</kbd>}
                      </li>
                    );
                  })}
                </ul>
              </li>
            );
          })}
          {notice && !q && (
            <li role="presentation" className="palette__notice">
              {notice}
            </li>
          )}
        </ul>
      </div>
    </div>
  );
}
