import type { ReactNode } from "react";

export const DOCS_URL =
  "https://github.com/gridhaven/gridhaven/blob/main/docs/api.md#backups-power-updates";

export default function OpsEmpty({
  title,
  tracks,
  action,
}: {
  title: string;
  tracks: string;
  action: ReactNode;
}) {
  return (
    <div className="empty">
      <h3 className="empty__title">{title}</h3>
      <p className="page__lede">
        {tracks} Plugins can push this data too; see{" "}
        <a href={DOCS_URL} target="_blank" rel="noreferrer">
          Backups, Power, Updates in the API docs
        </a>
        .
      </p>
      {action}
    </div>
  );
}
