import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import MetricSpark from "./MetricSpark";

afterEach(cleanup);

describe("MetricSpark", () => {
  it("labels the series with avg and max", () => {
    render(<MetricSpark label="CPU" values={[10, null, 40, 6]} />);
    expect(screen.getByRole("img").getAttribute("aria-label")).toBe("CPU last 24 h: avg 19 %, max 40 %");
  });

  it("says no data when every sample is null", () => {
    render(<MetricSpark label="RAM" values={[null, null]} />);
    expect(screen.getByRole("img").getAttribute("aria-label")).toBe("RAM last 24 h: no data");
    expect(screen.queryAllByTestId("spark-seg")).toHaveLength(0);
  });

  it("breaks the line at null samples", () => {
    render(<MetricSpark label="CPU" values={[10, 20, null, 30, 40]} />);
    expect(screen.getAllByTestId("spark-seg")).toHaveLength(2);
  });

  it("uses a fixed 0..100 scale and clamps", () => {
    const { container } = render(<MetricSpark label="CPU" values={[0, 100, 250]} width={100} height={24} />);
    const d = container.querySelector("path")!.getAttribute("d")!;
    const ys = [...d.matchAll(/ (-?[\d.]+)(?= L|$)/g)].map((m) => Number(m[1]));
    expect(ys).toEqual([22, 2, 2]);
  });

  it("draws bars only for present samples, in theme tokens", () => {
    const { container } = render(<MetricSpark label="CPU" variant="bar" values={[50, null, 100]} />);
    const bars = screen.getAllByTestId("spark-bar");
    expect(bars).toHaveLength(2);
    expect(bars[0].getAttribute("fill")).toBe("var(--action)");
    expect(container.innerHTML).not.toMatch(/#[0-9a-f]{3,6}/i);
  });
});
