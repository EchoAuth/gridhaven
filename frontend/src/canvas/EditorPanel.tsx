import type { ReactNode } from "react";
import { CloseIcon } from "../icons/nav";
import "./editor.css";

interface EditorPanelProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** "sheet": a bottom sheet instead of a full-screen panel below 640px. */
  variant?: "sheet";
}

export default function EditorPanel({ title, onClose, children, variant }: EditorPanelProps) {
  return (
    <aside className={variant === "sheet" ? "editor-panel editor-panel--sheet" : "editor-panel"} aria-label="Inspector">
      <header className="editor-panel__head">
        <h2 className="editor-panel__title">{title}</h2>
        <button
          type="button"
          className="icon-btn"
          aria-label="Close panel"
          onClick={onClose}
        >
          <CloseIcon />
        </button>
      </header>
      <div className="editor-panel__body">{children}</div>
    </aside>
  );
}
