import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

export const ActionsSlotContext = createContext<HTMLElement | null>(null);

/** Renders its children into the top bar's action slot (nothing outside the shell). */
export function TopbarActions({ children }: { children: ReactNode }) {
  const slot = useContext(ActionsSlotContext);
  return slot ? createPortal(children, slot) : null;
}
