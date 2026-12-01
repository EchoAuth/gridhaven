import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from "react";
import { ExportIcon } from "../icons/nav";
import { getTheme, resolveTheme } from "../theme";
import type { Theme } from "../themes";
import type { CanvasPattern } from "../api/types";
import { getCanvasPattern } from "./canvasPattern";
import "./export.css";

export interface ExportMenuHandle {
  openImport: () => void;
}

interface Props {
  /** No nodes or zones on screen: image rows are disabled. */
  empty: boolean;
  busy: boolean;
  /** Unsaved changes: the JSON export is the server copy. */
  dirty: boolean;
  /** The theme and pattern are read at click time, so a switch applies without a reload. */
  onImage: (kind: "png" | "svg", theme: Theme, pattern: CanvasPattern) => void;
  onExportLayout: () => void;
  onImportFile: (file: File) => void;
}

const ExportMenu = forwardRef<ExportMenuHandle, Props>(function ExportMenu(
  { empty, busy, dirty, onImage, onExportLayout, onImportFile },
  ref,
) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const menuId = useId();

  useImperativeHandle(ref, () => ({ openImport: () => fileRef.current?.click() }), []);

  const items = () =>
    Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [],
    );

  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    if (refocus) btnRef.current?.focus();
  }, []);

  useEffect(() => {
    if (open) items()[0]?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const onMenuKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const list = items();
    const i = list.indexOf(document.activeElement as HTMLButtonElement);
    const go = (n: number) => {
      e.preventDefault();
      list[(n + list.length) % list.length]?.focus();
    };
    if (e.key === "ArrowDown") go(i + 1);
    else if (e.key === "ArrowUp") go(i < 0 ? -1 : i - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(-1);
    else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    } else if (e.key === "Tab") setOpen(false);
  };

  const onButtonKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowDown" && !open && !busy) {
      e.preventDefault();
      setOpen(true);
    }
  };

  const pick = (fn: () => void) => () => {
    close(false);
    fn();
  };

  const onFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) onImportFile(file);
  };

  const image = (kind: "png" | "svg") => () => onImage(kind, resolveTheme(getTheme()), getCanvasPattern());

  const none = empty ? "Nothing to export yet" : undefined;

  return (
    <div className="export-menu" ref={rootRef}>
      <button
        ref={btnRef}
        type="button"
        className="btn btn--secondary export-menu__btn"
        aria-label={busy ? "Exporting" : "Export"}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={busy}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={onButtonKey}
      >
        <ExportIcon className="export-menu__icon" aria-hidden="true" />
        <span className="canvas-bar__more">{busy ? "Exporting" : "Export"}</span>
      </button>
      {open && (
        <div
          id={menuId}
          ref={menuRef}
          role="menu"
          aria-label="Export"
          className="export-menu__list"
          onKeyDown={onMenuKey}
        >
          <button
            type="button"
            role="menuitem"
            className="export-menu__item"
            disabled={empty}
            title={none}
            onClick={pick(image("png"))}
          >
            Download PNG
          </button>
          <button
            type="button"
            role="menuitem"
            className="export-menu__item"
            disabled={empty}
            title={none}
            onClick={pick(image("svg"))}
          >
            Download SVG
          </button>
          <button type="button" role="menuitem" className="export-menu__item" onClick={pick(onExportLayout)}>
            <span>Download layout JSON</span>
            {dirty && <span className="export-menu__note">saved layout only</span>}
          </button>
          <div role="separator" className="export-menu__sep" />
          <button
            type="button"
            role="menuitem"
            className="export-menu__item"
            onClick={pick(() => fileRef.current?.click())}
          >
            Import layout JSON...
          </button>
        </div>
      )}
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={onFile}
      />
    </div>
  );
});

export default ExportMenu;
