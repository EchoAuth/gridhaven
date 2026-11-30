import type { CheckState } from "../api/types";
import type { FaceplateStatus } from "../canvas/Faceplate";

/** Maps a node's aggregate check state to a faceplate dot; no checks means no dot. */
export function toFaceplateStatus(s?: CheckState): FaceplateStatus | undefined {
  switch (s) {
    case "up":
      return "ok";
    case "down":
      return "down";
    case "unknown":
      return "unknown";
    default:
      return undefined;
  }
}
