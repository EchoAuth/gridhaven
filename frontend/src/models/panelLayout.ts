import type { DeviceModel, PortType } from "../api/types";

export interface PanelPort {
  number: number;
  label: string;
  group: string;
  type: PortType;
  poe: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Baseline of the number label: above row 0, below the last row of the group. */
  labelY: number;
}

export interface PanelLayout {
  width: number;
  height: number;
  ports: PanelPort[];
}

export const PORT_H = 14;
export const PORT_GAP = 4;
export const GROUP_GAP = 12;
export const PAD = 8;
/** Room for the number labels above the first and below the last row. */
export const LABEL_BAND = 11;

const PORT_W: Record<PortType, number> = {
  rj45: 18,
  console: 18,
  mgmt: 18,
  usb: 18,
  sfp: 22,
  sfp_plus: 22,
  sfp28: 22,
  qsfp: 28,
};

export const portWidth = (t: PortType): number => PORT_W[t] ?? 18;

/** Pure geometry for a device's front panel; groups run left to right in `groups` order. */
export function panelLayout(model: DeviceModel): PanelLayout {
  const ports: PanelPort[] = [];
  const top = PAD + LABEL_BAND;
  let x = PAD;
  let maxRows = 1;
  model.groups.forEach((g, gi) => {
    const mine = model.ports.filter((p) => p.group === g.id);
    if (mine.length === 0) return;
    const w = Math.max(...mine.map((p) => portWidth(p.type)));
    const cols = Math.max(...mine.map((p) => p.col)) + 1;
    const rows = Math.max(...mine.map((p) => p.row)) + 1;
    maxRows = Math.max(maxRows, rows);
    for (const p of mine) {
      const y = top + p.row * (PORT_H + PORT_GAP);
      ports.push({
        number: p.number,
        label: p.label,
        group: p.group,
        type: p.type,
        poe: p.poe,
        x: x + p.col * (w + PORT_GAP),
        y,
        w: portWidth(p.type),
        h: PORT_H,
        labelY: p.row === 0 ? y - 3 : y + PORT_H + 9,
      });
    }
    x += cols * w + (cols - 1) * PORT_GAP;
    if (gi < model.groups.length - 1) x += GROUP_GAP;
  });
  const width = x + PAD;
  const height = top + maxRows * PORT_H + (maxRows - 1) * PORT_GAP + LABEL_BAND + 8 + PAD;
  return { width, height, ports };
}
