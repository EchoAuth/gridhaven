import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getLinkStyle,
  registerLinkStyleSync,
  setLinkStyle,
  syncLinkStyleFromServer,
} from "./linkStyle";
import { api } from "../api/client";

beforeEach(() => {
  localStorage.clear();
  registerLinkStyleSync(null);
  vi.restoreAllMocks();
});

describe("link style store", () => {
  it("defaults to curved and persists", () => {
    expect(getLinkStyle()).toBe("curved");
    setLinkStyle("orthogonal");
    expect(localStorage.getItem("gridhaven.linkStyle")).toBe("orthogonal");
    expect(getLinkStyle()).toBe("orthogonal");
  });

  it("reads an invalid stored value as curved", () => {
    localStorage.setItem("gridhaven.linkStyle", "zigzag");
    expect(getLinkStyle()).toBe("curved");
  });

  it("syncs a change to the server", () => {
    const put = vi
      .spyOn(api.settings, "putUi")
      .mockResolvedValue({ theme: "system", canvas_pattern: "theme", link_style: "orthogonal" });
    registerLinkStyleSync((s) => api.settings.putUi({ link_style: s }));
    setLinkStyle("orthogonal");
    expect(put).toHaveBeenCalledWith({ link_style: "orthogonal" });
  });

  it("takes the server value without writing it back", async () => {
    const fn = vi.fn();
    registerLinkStyleSync(fn);
    await syncLinkStyleFromServer(() => Promise.resolve({ link_style: "orthogonal" }));
    expect(getLinkStyle()).toBe("orthogonal");
    await syncLinkStyleFromServer(() => Promise.resolve({ link_style: "bogus" }));
    await syncLinkStyleFromServer(() => Promise.reject(new Error("x")));
    expect(getLinkStyle()).toBe("orthogonal");
    expect(fn).not.toHaveBeenCalled();
  });
});
