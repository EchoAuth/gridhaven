import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DependencyList,
  type ReactNode,
} from "react";
import CommandPalette from "./CommandPalette";

export type Command = {
  id: string;
  label: string;
  group: "Navigate" | "Canvas" | "Devices" | "Docs" | "App";
  hint?: string;
  keywords?: string[];
  run: () => void;
};

type Ctx = {
  open: boolean;
  openPalette: () => void;
  closePalette: () => void;
  setNotice: (n: string | null) => void;
  register: (key: symbol, cmds: Command[]) => () => void;
};

const CommandsContext = createContext<Ctx | null>(null);

export function CommandsProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [registry, setRegistry] = useState<Map<symbol, Command[]>>(() => new Map());

  const register = useCallback((key: symbol, cmds: Command[]) => {
    setRegistry((r) => new Map(r).set(key, cmds));
    return () =>
      setRegistry((r) => {
        const next = new Map(r);
        next.delete(key);
        return next;
      });
  }, []);

  const openPalette = useCallback(() => setOpen(true), []);
  const closePalette = useCallback(() => setOpen(false), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const commands = useMemo(() => [...registry.values()].flat(), [registry]);
  const value = useMemo(
    () => ({ open, openPalette, closePalette, setNotice, register }),
    [open, openPalette, closePalette, register],
  );

  return (
    <CommandsContext.Provider value={value}>
      {children}
      {open && <CommandPalette commands={commands} notice={notice} onClose={closePalette} />}
    </CommandsContext.Provider>
  );
}

export function useCommands(): Ctx | null {
  return useContext(CommandsContext);
}

/** Registers commands while the caller is mounted; a no-op outside a provider. */
export function useRegisterCommands(cmds: Command[], deps: DependencyList) {
  const ctx = useContext(CommandsContext);
  const register = ctx?.register;
  const key = useRef(Symbol("commands"));
  useEffect(() => {
    if (!register) return;
    return register(key.current, cmds);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [register, ...deps]);
}
