import { cleanup, fireEvent, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createSequenceMatcher, isTypingTarget, useHotkeys } from "./hotkeys";

afterEach(cleanup);

describe("createSequenceMatcher", () => {
  it("matches single keys at once", () => {
    const feed = createSequenceMatcher(["n", "g c"]);
    expect(feed("n", 0)).toBe("n");
  });

  it("matches a sequence within the timeout", () => {
    const feed = createSequenceMatcher(["g c"]);
    expect(feed("g", 0)).toBeNull();
    expect(feed("c", 900)).toBe("g c");
  });

  it("drops the prefix after the timeout", () => {
    const feed = createSequenceMatcher(["g c"]);
    feed("g", 0);
    expect(feed("c", 1500)).toBeNull();
    expect(feed("c", 1600)).toBeNull();
  });

  it("restarts on a wrong second key", () => {
    const feed = createSequenceMatcher(["g c"]);
    feed("g", 0);
    expect(feed("x", 100)).toBeNull();
    expect(feed("c", 200)).toBeNull();
  });
});

describe("isTypingTarget", () => {
  it("flags fields and contentEditable only", () => {
    expect(isTypingTarget(document.createElement("input"))).toBe(true);
    expect(isTypingTarget(document.createElement("select"))).toBe(true);
    expect(isTypingTarget(document.createElement("textarea"))).toBe(true);
    const ce = document.createElement("div");
    ce.contentEditable = "true";
    expect(isTypingTarget(ce)).toBe(true);
    expect(isTypingTarget(document.createElement("button"))).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});

describe("useHotkeys", () => {
  it("fires, and ignores typing targets and modifiers", () => {
    const n = vi.fn();
    renderHook(() => useHotkeys({ n }));
    const ev = fireEvent.keyDown(document.body, { key: "n" });
    expect(n).toHaveBeenCalledTimes(1);
    expect(ev).toBe(false); // preventDefault was called

    const input = document.body.appendChild(document.createElement("input"));
    fireEvent.keyDown(input, { key: "n" });
    fireEvent.keyDown(document.body, { key: "n", ctrlKey: true });
    fireEvent.keyDown(document.body, { key: "n", metaKey: true });
    fireEvent.keyDown(document.body, { key: "n", altKey: true });
    expect(n).toHaveBeenCalledTimes(1);
    input.remove();
  });

  it("does not fire on Shift+N or a capital", () => {
    const n = vi.fn();
    renderHook(() => useHotkeys({ n }));
    fireEvent.keyDown(document.body, { key: "N", shiftKey: true });
    expect(n).not.toHaveBeenCalled();
  });
});
