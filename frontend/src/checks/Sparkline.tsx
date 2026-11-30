import type { CheckResult } from "../api/types";

const W = 4;
const GAP = 1;
const H = 28;

/** One bar per result, oldest on the left. `results` arrive newest first. */
export default function Sparkline({ results }: { results: CheckResult[] }) {
  const ordered = [...results].reverse();
  const up = ordered.filter((r) => r.state === "up").length;
  const down = ordered.filter((r) => r.state === "down").length;
  const max = Math.max(1, ...ordered.map((r) => r.latency_ms ?? 0));
  const label = `Last ${ordered.length} results: ${up} up, ${down} down`;
  return (
    <svg
      className="spark"
      role="img"
      aria-label={label}
      width={Math.max(1, ordered.length * (W + GAP) - GAP)}
      height={H}
      viewBox={`0 0 ${Math.max(1, ordered.length * (W + GAP) - GAP)} ${H}`}
    >
      {ordered.map((r, i) => {
        const h =
          r.state === "down" || r.latency_ms === null
            ? H
            : Math.max(3, Math.round((r.latency_ms / max) * (H - 4)) + 3);
        return (
          <rect
            key={r.id}
            className={`spark__bar spark__bar--${r.state}`}
            x={i * (W + GAP)}
            y={H - h}
            width={W}
            height={h}
            rx={1}
          />
        );
      })}
    </svg>
  );
}
