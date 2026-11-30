import type { ReactNode } from "react";

export function DetailList({ rows }: { rows: [string, ReactNode][] }) {
  const shown = rows.filter(([, v]) => v !== "" && v !== null && v !== undefined);
  return (
    <dl className="ro-details">
      {shown.map(([k, v]) => (
        <div key={k} className="ro-details__row">
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
