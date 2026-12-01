import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLiveStatus } from "./useLiveStatus";

class FakeEventSource {
  static last: FakeEventSource | undefined;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  listeners = new Map<string, (e: MessageEvent<string>) => void>();
  close = vi.fn();
  constructor(public url: string) {
    FakeEventSource.last = this;
  }
  addEventListener(type: string, fn: (e: MessageEvent<string>) => void) {
    this.listeners.set(type, fn);
  }
  emit(data: unknown) {
    this.listeners.get("check_state")?.({ data: JSON.stringify(data) } as MessageEvent<string>);
  }
}

const rows = [{ node_id: 5, state: "down", checks: 1, last_seen: "2026-01-01T10:00:00Z", last_change_at: null }];
const respond = (body: unknown) =>
  vi.fn().mockResolvedValue({ ok: true, status: 200, statusText: "", json: () => Promise.resolve(body) });

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("EventSource", FakeEventSource);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("useLiveStatus", () => {
  it("fetches status, debounces refetch on check_state, errors, and closes", async () => {
    const fetchMock = respond(rows);
    vi.stubGlobal("fetch", fetchMock);
    const { result, unmount } = renderHook(() => useLiveStatus(1));
    expect(result.current.connection).toBe("connecting");
    await act(async () => {});
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/canvases/1/status");
    expect(result.current.statuses.get(5)).toBe("down");
    const es = FakeEventSource.last!;
    expect(es.url).toBe("/api/events");

    // open triggers a catch-up fetch and goes live
    await act(async () => es.onopen?.());
    expect(result.current.connection).toBe("live");
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // two events inside the window -> one refetch
    act(() => {
      es.emit({ type: "check_state", check_id: 1, node_id: 5, state: "up", previous: "down", at: "" });
      es.emit({ type: "check_state", check_id: 1, node_id: 5, state: "up", previous: "down", at: "" });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);

    act(() => es.onerror?.());
    expect(result.current.connection).toBe("reconnecting");

    unmount();
    expect(es.close).toHaveBeenCalled();
  });

  it("keeps lastSeen from the fetch and moves it on an up event", async () => {
    vi.stubGlobal("fetch", respond(rows));
    const { result } = renderHook(() => useLiveStatus(1));
    await act(async () => {});
    expect(result.current.lastSeen.get(5)).toBe("2026-01-01T10:00:00Z");
    const es = FakeEventSource.last!;
    act(() => {
      es.emit({ type: "check_state", check_id: 1, node_id: 5, state: "down", previous: "up", at: "2026-01-01T12:00:00Z" });
    });
    expect(result.current.lastSeen.get(5)).toBe("2026-01-01T10:00:00Z");
    act(() => {
      es.emit({ type: "check_state", check_id: 1, node_id: 5, state: "up", previous: "down", at: "2026-01-01T11:00:00Z" });
    });
    expect(result.current.lastSeen.get(5)).toBe("2026-01-01T11:00:00Z");
  });

  it("reports reconnecting when the status fetch fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    const { result } = renderHook(() => useLiveStatus(1));
    await act(async () => {});
    expect(result.current.connection).toBe("reconnecting");
    expect(result.current.statuses.size).toBe(0);
  });
});
