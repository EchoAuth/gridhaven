import type { Connection } from "./useLiveStatus";
import "./live.css";

const TEXT: Record<Connection, string> = {
  live: "Live",
  connecting: "Connecting",
  reconnecting: "Reconnecting",
};

export default function LiveIndicator({ connection }: { connection: Connection }) {
  const text = TEXT[connection];
  return (
    <span
      className={`live live--${connection}`}
      role="status"
      aria-live="polite"
      title={`Status feed: ${text}`}
    >
      <span className="live__dot" aria-hidden="true" />
      <span className="live__text">{text}</span>
    </span>
  );
}
