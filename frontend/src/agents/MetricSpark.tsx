export type MetricSparkProps = {
  values: (number | null)[];
  /** Metric name used in the accessible label, e.g. "CPU". */
  label: string;
  variant?: "line" | "bar";
  width?: number;
  height?: number;
  /** Period text in the accessible label. */
  period?: string;
};

const PAD = 2;

const clamp = (v: number) => Math.min(100, Math.max(0, v));

/** Tiny SVG trend on a fixed 0..100 scale. Null samples leave a gap. */
export default function MetricSpark({ values, label, variant = "line", width = 96, height = 24, period = "last 24 h" }: MetricSparkProps) {
  const n = values.length;
  const nums = values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const avg = nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;
  const max = nums.length ? Math.max(...nums) : 0;
  const aria = nums.length
    ? `${label} ${period}: avg ${Math.round(avg)} %, max ${Math.round(max)} %`
    : `${label} ${period}: no data`;

  const innerH = height - PAD * 2;
  const step = n > 1 ? (width - PAD * 2) / (n - 1) : 0;
  const x = (i: number) => (n > 1 ? PAD + i * step : width / 2);
  const y = (v: number) => +(PAD + innerH - (clamp(v) / 100) * innerH).toFixed(2);

  let body: React.ReactNode;
  if (variant === "bar") {
    const bw = Math.max(1, (width - PAD * 2) / Math.max(n, 1) - 1);
    body = values.map((v, i) =>
      typeof v === "number" && Number.isFinite(v) ? (
        <rect
          key={i}
          data-testid="spark-bar"
          x={+(PAD + (i * (width - PAD * 2)) / Math.max(n, 1)).toFixed(2)}
          y={y(v)}
          width={+bw.toFixed(2)}
          height={+(height - PAD - y(v)).toFixed(2)}
          fill="var(--action)"
        />
      ) : null,
    );
  } else {
    const segs: string[] = [];
    let cur = "";
    values.forEach((v, i) => {
      if (typeof v === "number" && Number.isFinite(v)) {
        const pt = `${+x(i).toFixed(2)} ${y(v)}`;
        cur += cur ? ` L${pt}` : `M${pt}`;
      } else if (cur) {
        segs.push(cur);
        cur = "";
      }
    });
    if (cur) segs.push(cur);
    body = segs.map((d, i) => (
      <path
        key={i}
        data-testid="spark-seg"
        // A lone sample draws as a dot (round cap on a zero-length segment).
        d={d.includes("L") ? d : `${d} l0 0`}
        fill="none"
        stroke="var(--action)"
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    ));
  }

  return (
    <svg
      className="metric-spark"
      role="img"
      aria-label={aria}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
    >
      <line x1={0} x2={width} y1={height - 0.5} y2={height - 0.5} stroke="var(--line)" strokeWidth={1} />
      {body}
    </svg>
  );
}
