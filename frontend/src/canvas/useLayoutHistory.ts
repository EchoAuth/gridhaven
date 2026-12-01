import { useCallback, useRef, useState, type MutableRefObject } from "react";
import type { DeviceFlowNode, ZoneFlowNode } from "./flowTypes";
import { History, snapshot, type LayoutSnapshot } from "./history";

type FlowNode = ZoneFlowNode | DeviceFlowNode;

interface Sources {
  nodesRef: MutableRefObject<FlowNode[]>;
  collapsedRef: MutableRefObject<Set<string>>;
  dirtyRef: MutableRefObject<boolean>;
}

export function useLayoutHistory({ nodesRef, collapsedRef, dirtyRef }: Sources) {
  const [history] = useState(() => new History());
  const ref = useRef(history);
  const [flags, setFlags] = useState({ canUndo: false, canRedo: false });
  const sync = useCallback(() => {
    const h = ref.current;
    setFlags((f) => (f.canUndo === h.canUndo && f.canRedo === h.canRedo ? f : { canUndo: h.canUndo, canRedo: h.canRedo }));
  }, []);
  const current = useCallback(
    () => snapshot(nodesRef.current, collapsedRef.current, dirtyRef.current),
    [nodesRef, collapsedRef, dirtyRef],
  );

  /** Snapshots the state before a change. Returns the snapshot and whether it was stored. */
  const record = useCallback(() => {
    const before = current();
    const pushed = ref.current.push(before);
    sync();
    return { before, pushed };
  }, [current, sync]);

  const undo = useCallback((): LayoutSnapshot | null => {
    const s = ref.current.undo(current());
    sync();
    return s;
  }, [current, sync]);

  const redo = useCallback((): LayoutSnapshot | null => {
    const s = ref.current.redo(current());
    sync();
    return s;
  }, [current, sync]);

  const pop = useCallback(() => {
    ref.current.pop();
    sync();
  }, [sync]);

  const markAllDirty = useCallback(() => ref.current.markAllDirty(), []);

  const clear = useCallback(() => {
    ref.current.clear();
    sync();
  }, [sync]);

  return { ...flags, record, undo, redo, pop, markAllDirty, clear, current };
}
