import type { Rack, RackFace, RackUnit } from "../api/types";

export type ElevationRow = { u: number; unit?: RackUnit; start: boolean };

const topOf = (u: RackUnit) => u.position_u + u.height_u - 1;

/** One row per U on a face, from the top U down to U1. `start` marks the topmost row of a unit. */
export function rows(rack: Rack, face: RackFace): ElevationRow[] {
  const units = rack.units.filter((x) => x.face === face);
  const out: ElevationRow[] = [];
  for (let u = rack.height_u; u >= 1; u--) {
    const unit = units.find((x) => x.position_u <= u && u <= topOf(x));
    out.push(unit ? { u, unit, start: u === topOf(unit) } : { u, start: false });
  }
  return out;
}

/** Bounds and overlap on one face, the same rules the backend applies. */
export function canPlace(
  rack: Rack,
  face: RackFace,
  heightU: number,
  positionU: number,
  ignoreUnitId?: number,
): boolean {
  if (!Number.isInteger(heightU) || !Number.isInteger(positionU)) return false;
  if (heightU < 1 || positionU < 1 || positionU + heightU - 1 > rack.height_u) return false;
  const top = positionU + heightU - 1;
  return !rack.units.some(
    (x) => x.face === face && x.id !== ignoreUnitId && x.position_u <= top && positionU <= topOf(x),
  );
}

/** Every bottom U where a device of this height fits on the face, ascending. */
export function freeStarts(rack: Rack, face: RackFace, heightU: number): number[] {
  const out: number[] = [];
  for (let p = 1; p <= rack.height_u; p++) if (canPlace(rack, face, heightU, p)) out.push(p);
  return out;
}
