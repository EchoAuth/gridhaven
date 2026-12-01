import { createContext } from "react";
import type { Rect } from "./routing";

/** Flow node id to the absolute rect of each measured device. */
export const ObstaclesContext = createContext<Map<string, Rect>>(new Map());
