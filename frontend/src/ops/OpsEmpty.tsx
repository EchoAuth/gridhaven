import type { ReactNode } from "react";

export const DOCS_URL =
  "https://github.com/gridhaven/gridhaven/blob/main/docs/api.md#backups-power-updates";

export const CONFIGS_DOCS_URL =
  "https://github.com/gridhaven/gridhaven/blob/main/docs/api.md#configs-and-logs";

export default function OpsEmpty({
  title,
  tracks,
  action,
  docsUrl = DOCS_URL,
  docsLabel = "Backups, Power, Updates in the API docs",
  feed = "Plugins can push this data too; see",
}: {
  title: string;
  tracks: string;
  action: ReactNode;
  docsUrl?: string;
  docsLabel?: string;
  feed?: string;
}) {
  return (
    <div className="empty">
      <h3 className="empty__title">{title}</h3>
      <p className="page__lede">
        {tracks} {feed}{" "}
        <a href={docsUrl} target="_blank" rel="noreferrer">
          {docsLabel}
        </a>
        .
      </p>
      {action}
    </div>
  );
}
