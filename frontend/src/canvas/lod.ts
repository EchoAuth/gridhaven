/** Level of detail for device cards, chosen from the canvas zoom. Pure; the card box never changes size. */
export type Lod = "far" | "mid" | "detail";

export const LOD_FAR = 0.6;
export const LOD_DETAIL = 1.2;
export const LOD_HYSTERESIS = 0.05;

// Rounded so 1.2 - 0.05 compares as 1.15 and 0.6 + 0.05 as 0.65.
const r3 = (n: number) => Math.round(n * 1000) / 1000;

function plain(zoom: number): Lod {
  if (!(zoom >= LOD_FAR)) return "far"; // also NaN
  return zoom > LOD_DETAIL ? "detail" : "mid";
}

/** Without `prev`: plain thresholds. With `prev`: a level is only left once zoom is 0.05 past its boundary. */
export function lodForZoom(zoom: number, prev?: Lod): Lod {
  if (Number.isNaN(zoom)) return "far";
  const z = r3(zoom);
  if (prev === "far" && z < r3(LOD_FAR + LOD_HYSTERESIS)) return "far";
  if (prev === "detail" && z > r3(LOD_DETAIL - LOD_HYSTERESIS)) return "detail";
  return plain(zoom);
}
