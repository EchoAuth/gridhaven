import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { PortSource } from "../api/types";
import SourceChip, { SOURCE_LABEL } from "./SourceChip";

afterEach(cleanup);

const SOURCES: PortSource[] = ["lldp", "cdp", "mac", "arp", "snmp", "cable", "manual"];
const LABELS = ["LLDP", "CDP", "MAC", "ARP", "SNMP", "Cable", "Manual"];

describe("SourceChip", () => {
  it.each(SOURCES.map((s, i) => [s, LABELS[i]]))("renders %s as %s", (source, label) => {
    render(<SourceChip source={source as PortSource} />);
    expect(screen.getByText(label).className).toContain(`ports__src--${source}`);
  });

  it("covers every source", () => {
    expect(Object.keys(SOURCE_LABEL).sort()).toEqual([...SOURCES].sort());
  });

  it("builds the title from the observation age", () => {
    const at = new Date(Date.now() - 180_000).toISOString();
    render(<SourceChip source="snmp" observedAt={at} />);
    expect(screen.getByText("SNMP").getAttribute("title")).toBe("SNMP, observed 3m ago");
  });
});
