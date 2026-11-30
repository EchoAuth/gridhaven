import {
  forwardRef,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import type { NodeType } from "../api/types";
import { rank } from "../app/fuzzy";
import { SearchIcon } from "../icons/nav";
import { nodeIcons } from "../icons/nodes";
import "./search.css";

export interface SearchDevice {
  id: number;
  type: NodeType;
  label: string;
  hostname: string;
  ip: string;
}

export interface CanvasSearchHandle {
  focus: () => void;
}

const MAX = 8;
const haystack = (d: SearchDevice) => `${d.label} ${d.hostname} ${d.ip}`;

const CanvasSearch = forwardRef<CanvasSearchHandle, { devices: SearchDevice[]; onPick: (id: number) => void }>(
  function CanvasSearch({ devices, onPick }, ref) {
    const [query, setQuery] = useState("");
    const [active, setActive] = useState(0);
    const [expanded, setExpanded] = useState(false);
    const [focusTick, setFocusTick] = useState(0);
    const [listOpen, setListOpen] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);
    const btnRef = useRef<HTMLButtonElement>(null);
    const uid = useId();
    const listId = `${uid}-list`;
    const empty = devices.length === 0;
    const q = query.trim();

    useImperativeHandle(ref, () => ({
      focus: () => {
        inputRef.current?.focus();
        setExpanded(true);
        setFocusTick((t) => t + 1);
      },
    }));

    useEffect(() => {
      if (focusTick) inputRef.current?.focus();
    }, [focusTick]);

    const results = useMemo(() => {
      if (!q) return [];
      return rank(q, devices, haystack).slice(0, MAX);
    }, [q, devices]);

    const index = results.length ? Math.min(active, results.length - 1) : -1;
    const optId = (i: number) => `${uid}-opt-${i}`;
    const showList = listOpen && !!q && !empty;

    function pick(d: SearchDevice) {
      setQuery("");
      setListOpen(false);
      onPick(d.id);
    }

    function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
      if (e.key === "Escape") {
        e.preventDefault();
        setQuery("");
        setListOpen(false);
        inputRef.current?.blur();
        setExpanded(false);
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (!results.length) return;
        e.preventDefault();
        const step = e.key === "ArrowDown" ? 1 : -1;
        setActive((index + step + results.length) % results.length);
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (index >= 0) pick(results[index]);
      }
    }

    return (
      <div className="csearch" data-expanded={expanded ? "" : undefined}>
        <button
          ref={btnRef}
          type="button"
          className="icon-btn csearch__toggle"
          aria-label="Open device search"
          onClick={() => {
            setExpanded(true);
            setFocusTick((t) => t + 1);
          }}
        >
          <SearchIcon />
        </button>
        <div className="csearch__field">
          <input
            ref={inputRef}
            className="csearch__input"
            type="search"
            role="combobox"
            aria-label="Search devices"
            aria-expanded={showList}
            aria-controls={listId}
            aria-activedescendant={showList && index >= 0 ? optId(index) : undefined}
            aria-autocomplete="list"
            autoComplete="off"
            spellCheck={false}
            placeholder={empty ? "No devices yet" : "Search devices"}
            disabled={empty}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
              setListOpen(true);
            }}
            onFocus={() => setListOpen(true)}
            onBlur={() => {
              setListOpen(false);
              if (!query) setExpanded(false);
            }}
            onKeyDown={onKeyDown}
          />
          {!empty && <kbd className="kbd csearch__kbd" aria-hidden="true">/</kbd>}
          <ul
            id={listId}
            role="listbox"
            aria-label="Device results"
            className="csearch__list"
            hidden={!showList}
          >
            {showList && results.length === 0 && (
              <li role="presentation" className="csearch__empty">
                No devices match &ldquo;{q}&rdquo;
              </li>
            )}
            {showList &&
              results.map((d, i) => {
                const Ico = nodeIcons[d.type];
                return (
                  <li
                    key={d.id}
                    id={optId(i)}
                    role="option"
                    aria-selected={i === index}
                    className="csearch__row"
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseMove={() => i !== index && setActive(i)}
                    onClick={() => pick(d)}
                  >
                    <Ico />
                    <span className="csearch__label">{d.label}</span>
                    <span className="csearch__ip num">{d.ip}</span>
                  </li>
                );
              })}
          </ul>
        </div>
      </div>
    );
  },
);

export default CanvasSearch;
