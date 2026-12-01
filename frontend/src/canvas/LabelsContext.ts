import { createContext } from "react";

export interface LabelsState {
  showLabels: boolean;
}

export const LabelsContext = createContext<LabelsState>({ showLabels: false });
