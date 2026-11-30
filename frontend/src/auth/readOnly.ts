import { createContext, useContext } from "react";

export interface ReadOnlyState {
  readOnly: boolean;
  /** Route prefix for in-app links: "" normally, "/share/<key>" in a shared view. */
  base: string;
}

export const ReadOnlyContext = createContext<ReadOnlyState>({ readOnly: false, base: "" });

export function useReadOnly(): boolean {
  return useContext(ReadOnlyContext).readOnly;
}

/** Prefix to put in front of in-app paths such as "/docs/x". */
export function useBasePath(): string {
  return useContext(ReadOnlyContext).base;
}
