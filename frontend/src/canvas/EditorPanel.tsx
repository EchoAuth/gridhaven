import type { ReactNode } from "react";
import { CloseIcon } from "../icons/nav";
import "./editor.css";

interface EditorPanelProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
}

export default function EditorPanel({ title, onClose, children }: EditorPanelProps) {
  return (
    <aside className="editor-panel" aria-label="Inspector">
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
