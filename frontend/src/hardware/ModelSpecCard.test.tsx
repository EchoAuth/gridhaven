import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { ModelSpecs } from "../api/types";
import ModelSpecCard from "./ModelSpecCard";

afterEach(cleanup);

const full: ModelSpecs = {
  form_factor: "mini",
  release_year: 2023,
  cpu_options: [{ name: "Core i5-1240P", cores: 12, threads: 16, base_ghz: 1.7, boost_ghz: 4.4, tdp_w: 28 }],
  ram: { type: "DDR5", slots: 2, max_gb: 64, speed_mts: 4800 },
  storage: { m2_nvme: 1, bays_25: 1 },
  nics: [{ count: 2, speed_mbps: 2500, chipset: "i226-V" }],
  video: "HDMI 2.1",
  usb: "4 x USB-A",
  power_w: 65,
  power_type: "adapter",
  vpro_amt: true,
  dimensions_mm: { w: 115, d: 111, h: 35 },
  weight_kg: 0.6,
  source: "https://example.com/spec",
  verified: true,
};

describe("ModelSpecCard", () => {
  it("renders nothing for null, undefined and empty specs", () => {
    const a = render(<ModelSpecCard specs={null} />);
    expect(a.container.innerHTML).toBe("");
    const b = render(<ModelSpecCard specs={undefined} />);
    expect(b.container.innerHTML).toBe("");
    const c = render(<ModelSpecCard specs={{}} />);
    expect(c.container.innerHTML).toBe("");
  });

  it("shows every row, the verified badge and the source link", () => {
    render(<ModelSpecCard specs={full} />);
    expect(screen.getByRole("heading", { name: "Hardware specs" })).toBeTruthy();
    expect(screen.getByText("2 x 2.5 Gbps (i226-V)")).toBeTruthy();
    expect(screen.getByText("115 x 111 x 35 mm")).toBeTruthy();
    expect(screen.getByText(/65 W adapter/)).toBeTruthy();
    expect(screen.getByText(/Core i5-1240P, 12C\/16T/)).toBeTruthy();
    expect(screen.getByText("Verified")).toBeTruthy();
    const link = screen.getByRole("link", { name: "Source" });
    expect(link.getAttribute("href")).toBe("https://example.com/spec");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("hides missing fields and shows Unverified without a source link", () => {
    render(<ModelSpecCard specs={{ release_year: 2019, verified: false }} />);
    expect(screen.getByText("Year")).toBeTruthy();
    expect(screen.queryByText("Weight")).toBeNull();
    expect(screen.queryByText("CPU options")).toBeNull();
    expect(screen.queryByText("Dimensions")).toBeNull();
    expect(screen.getByText("Unverified")).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
  });
});
