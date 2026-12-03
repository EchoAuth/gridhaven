import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import AgentRollout from "./AgentRollout";
import { stubFetch } from "./testutil";

const rel = (o = {}) => ({
  latest_version: "0.4.0", sha256: null, outdated: 4, total: 6,
  rollout_pct: 50, rollout_source: "setting", eligible: 2, ...o,
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const input = async () => (await screen.findByLabelText("Staged rollout")) as HTMLInputElement;
const save = () => screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;

describe("AgentRollout", () => {
  it("renders the value and counts", async () => {
    stubFetch(() => ({ body: rel() }));
    render(<AgentRollout />);
    expect((await input()).value).toBe("50");
    expect(screen.getByText(/Offered to/).textContent).toBe("Offered to 2 of 4 outdated agents");
    expect(save().disabled).toBe(true);
    expect(screen.getByRole("button", { name: "50" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("a preset enables Save and PUTs the value, then shows the new counts", async () => {
    const f = stubFetch((m) => (m === "PUT" ? { body: rel({ rollout_pct: 25, eligible: 1 }) } : { body: rel() }));
    render(<AgentRollout />);
    await input();
    fireEvent.click(screen.getByRole("button", { name: "25" }));
    expect(save().disabled).toBe(false);
    fireEvent.click(save());
    await waitFor(() => expect(screen.getByText(/Offered to/).textContent).toContain("1 of 4"));
    const put = f.mock.calls.find((c) => c[1]?.method === "PUT")!;
    expect(put[0]).toBe("/api/agent-release/rollout");
    expect(JSON.parse(put[1].body)).toEqual({ rollout_pct: 25 });
    expect(save().disabled).toBe(true);
  });

  it("rejects 150 and disables Save", async () => {
    stubFetch(() => ({ body: rel() }));
    render(<AgentRollout />);
    fireEvent.change(await input(), { target: { value: "150" } });
    expect(screen.getByText("Enter a whole number from 0 to 100.")).toBeTruthy();
    expect(save().disabled).toBe(true);
  });

  it("shows Retry when loading fails", async () => {
    let fail = true;
    stubFetch(() => (fail ? { status: 500, body: { detail: "boom" } } : { body: rel() }));
    render(<AgentRollout />);
    const retry = await screen.findByRole("button", { name: "Retry" });
    fail = false;
    fireEvent.click(retry);
    expect((await input()).value).toBe("50");
  });

  it("keeps the typed value when saving fails", async () => {
    stubFetch((m) => (m === "PUT" ? { status: 500, body: { detail: "nope" } } : { body: rel() }));
    render(<AgentRollout />);
    fireEvent.change(await input(), { target: { value: "70" } });
    fireEvent.click(save());
    expect((await screen.findByRole("alert")).textContent).toContain("nope");
    expect((await input()).value).toBe("70");
  });

  it("shows the env hint and the paused note", async () => {
    stubFetch(() => ({ body: rel({ rollout_source: "env", rollout_pct: 0, eligible: 0 }) }));
    render(<AgentRollout />);
    await input();
    expect(screen.getByText(/Default from GRIDHAVEN_AGENT_ROLLOUT_PCT/)).toBeTruthy();
    expect(screen.getByText(/Updates paused/)).toBeTruthy();
  });
});
