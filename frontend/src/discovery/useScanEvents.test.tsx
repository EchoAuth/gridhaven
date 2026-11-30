import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useScanEvents } from "./useScanEvents";

type Listener = (e: MessageEvent<string>) => void;

class FakeEventSource {
  static last: FakeEventSource | null = null;
  url: string;
  closed = false;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  listeners = new Map<string, Listener>();
  constructor(url: string) {
    this.url = url;
    FakeEventSource.last = this;
  }
  addEventListener(name: string, fn: Listener) {
    this.listeners.set(name, fn);
  }
  close() {
    this.closed = true;
  }
  emit(name: string, data: unknown) {
    this.listeners.get(name)?.({ data: JSON.stringify(data) } as MessageEvent<string>);
  }
}

function Probe(props: Parameters<typeof useScanEvents>[0]) {
  const { connected } = useScanEvents(props);
  return <p>{connected ? "live" : "down"}</p>;
}

beforeEach(() => {
  vi.stubGlobal("EventSource", FakeEventSource);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("useScanEvents", () => {
  it("forwards progress and finished events, and closes on unmount", () => {
    const onProgress = vi.fn();
    const onFinished = vi.fn();
    const { unmount } = render(<Probe onProgress={onProgress} onFinished={onFinished} runningIds={[]} />);
    const es = FakeEventSource.last!;
    expect(es.url).toBe("/api/events");
    act(() => es.emit("scan.progress", { job_id: 1, progress: 0.4, hosts_found: 2 }));
    expect(onProgress).toHaveBeenCalledWith({ job_id: 1, progress: 0.4, hosts_found: 2 });
    act(() => es.emit("scan.finished", { job_id: 1, status: "done" }));
    expect(onFinished).toHaveBeenCalledWith({ job_id: 1, status: "done" });
    unmount();
    expect(es.closed).toBe(true);
  });

  it("polls running jobs every 2 s while the stream is not connected", async () => {
    vi.useFakeTimers();
    const job = { id: 5, status: "running", progress: 0.5, hosts_found: 1 };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: "",
      json: () => Promise.resolve(job),
    });
    vi.stubGlobal("fetch", fetchMock);
    const onPoll = vi.fn();
    render(<Probe onProgress={vi.fn()} onFinished={vi.fn()} runningIds={[5]} onPoll={onPoll} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(fetchMock.mock.calls[0][0]).toBe("/api/discovery/scans/5");
    expect(onPoll).toHaveBeenCalledWith(job);

    act(() => FakeEventSource.last!.onopen?.());
    fetchMock.mockClear();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
