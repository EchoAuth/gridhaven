import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryRouter, Link, RouterProvider } from "react-router";
import ModelEditor from "./ModelEditor";
import { ApiError, api } from "../api/client";
import type { DeviceModel } from "../api/types";
import { grp, mk } from "../models/panelLayout.fixtures";

const user: DeviceModel = mk(
  "my-switch",
  [
    grp({ id: "lan", type: "rj45", count: 8, poe: "1-4" }),
    grp({ id: "sfp", type: "sfp_plus", count: 2, start: 9, speed_mbps: 10000 }),
  ],
  { builtin: false, vendor: "Acme", name: "Box" },
);

function renderAt(path = "/models/my-switch/edit") {
  const router = createMemoryRouter(
    [
      {
        path: "/models",
        element: (
          <>
            <p>catalog</p>
            <Link to="/models/my-switch/edit">edit again</Link>
          </>
        ),
      },
      { path: "/models/:slug", element: <p>detail</p> },
      { path: "/models/:slug/edit", element: <ModelEditor /> },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

const ports = () => document.querySelectorAll("[data-port]").length;
const group = (n: number) => within(screen.getAllByRole("listitem").filter((li) => li.className.includes("medit__group"))[n]);
const save = () => screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ModelEditor", () => {
  it("shows a loading skeleton, then the model with its read-only slug and preview", async () => {
    vi.spyOn(api.models, "get").mockResolvedValue(user);
    renderAt();
    expect(screen.getByRole("status", { name: "Loading model" })).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Edit model" })).toBeTruthy();
    expect(screen.getByLabelText("Slug, read-only").textContent).toBe("my-switch");
    expect((screen.getByLabelText("Vendor") as HTMLInputElement).value).toBe("Acme");
    expect(ports()).toBe(10);
    expect(save().disabled).toBe(true);
    expect(screen.queryByText("Unsaved changes")).toBeNull();
  });

  it("changing a count redraws the preview", async () => {
    vi.spyOn(api.models, "get").mockResolvedValue(user);
    renderAt();
    await screen.findByRole("heading", { name: "Edit model" });
    fireEvent.change(group(0).getByLabelText("Count"), { target: { value: "12" } });
    expect(ports()).toBe(14);
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
    expect(save().disabled).toBe(false);
  });

  it("an invalid PoE range disables Save, lists the error and keeps the last valid preview", async () => {
    vi.spyOn(api.models, "get").mockResolvedValue(user);
    renderAt();
    await screen.findByRole("heading", { name: "Edit model" });
    fireEvent.change(group(0).getByLabelText("PoE ranges"), { target: { value: "1-99" } });
    expect(save().disabled).toBe(true);
    const alert = screen.getByRole("alert");
    expect(within(alert).getByText(/lies outside ports 1-8/)).toBeTruthy();
    expect(group(0).getByLabelText("PoE ranges").getAttribute("aria-invalid")).toBe("true");
    expect(ports()).toBe(10);
    fireEvent.change(group(0).getByLabelText("PoE ranges"), { target: { value: "1-2" } });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(save().disabled).toBe(false);
  });

  it("Save sends PUT with the draft, then clears the dirty state", async () => {
    vi.spyOn(api.models, "get").mockResolvedValue(user);
    const put = vi.spyOn(api.models, "update").mockResolvedValue(user);
    renderAt();
    await screen.findByRole("heading", { name: "Edit model" });
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Box 2" } });
    fireEvent.change(group(1).getByLabelText("Count"), { target: { value: "4" } });
    fireEvent.click(save());
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    const [slug, sent] = put.mock.calls[0];
    expect(slug).toBe("my-switch");
    expect(sent).toMatchObject({
      slug: "my-switch",
      vendor: "Acme",
      name: "Box 2",
      kind: "switch",
      height_u: 1,
    });
    expect(sent.groups[1]).toMatchObject({ id: "sfp", type: "sfp_plus", count: 4, start: 9, speed_mbps: 10000 });
    expect(sent.groups[0]).toMatchObject({ id: "lan", poe: "1-4", speed_mbps: 1000 });
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(save().disabled).toBe(true);
  });

  it("Ctrl+S saves", async () => {
    vi.spyOn(api.models, "get").mockResolvedValue(user);
    const put = vi.spyOn(api.models, "update").mockResolvedValue(user);
    renderAt();
    await screen.findByRole("heading", { name: "Edit model" });
    fireEvent.keyDown(window, { key: "s", ctrlKey: true });
    expect(put).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Other" } });
    fireEvent.keyDown(window, { key: "s", ctrlKey: true });
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
  });

  it("shows a server 422 inline and stays dirty", async () => {
    vi.spyOn(api.models, "get").mockResolvedValue(user);
    vi.spyOn(api.models, "update").mockRejectedValue(new ApiError(422, "slug in the body must equal the path", null, null));
    renderAt();
    await screen.findByRole("heading", { name: "Edit model" });
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Other" } });
    fireEvent.click(save());
    expect(await screen.findByText("slug in the body must equal the path")).toBeTruthy();
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
    expect(save().disabled).toBe(false);
  });

  it("moves and removes groups from their buttons", async () => {
    vi.spyOn(api.models, "get").mockResolvedValue(user);
    renderAt();
    await screen.findByRole("heading", { name: "Edit model" });
    expect((group(0).getByLabelText("Id") as HTMLInputElement).value).toBe("lan");
    fireEvent.click(screen.getByRole("button", { name: "Move group lan down" }));
    expect((group(0).getByLabelText("Id") as HTMLInputElement).value).toBe("sfp");
    expect((screen.getByRole("button", { name: "Move group sfp up" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Remove group sfp" }));
    expect(ports()).toBe(8);
    fireEvent.click(screen.getAllByRole("button", { name: "Add group" })[0]);
    expect(ports()).toBe(16);
    expect((group(1).getByLabelText("Id") as HTMLInputElement).value).toBe("group-2");
  });

  it("shows a read-only notice with Clone to edit for a built-in model", async () => {
    vi.spyOn(api.models, "get").mockResolvedValue({ ...user, builtin: true });
    renderAt();
    expect(await screen.findByText(/Built-in models are read-only/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Clone to edit" })).toBeTruthy();
    expect(screen.queryByLabelText("Vendor")).toBeNull();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("asks before leaving with unsaved changes and on reload", async () => {
    vi.spyOn(api.models, "get").mockResolvedValue(user);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const router = renderAt();
    await screen.findByRole("heading", { name: "Edit model" });
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Other" } });
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);

    void router.navigate("/models");
    await waitFor(() => expect(confirm).toHaveBeenCalledWith("Discard unsaved changes to this model?"));
    expect(router.state.location.pathname).toBe("/models/my-switch/edit");

    confirm.mockReturnValue(true);
    void router.navigate("/models");
    await waitFor(() => expect(router.state.location.pathname).toBe("/models"));
  });

  it("does not ask when nothing changed", async () => {
    vi.spyOn(api.models, "get").mockResolvedValue(user);
    const confirm = vi.spyOn(window, "confirm");
    const router = renderAt();
    await screen.findByRole("heading", { name: "Edit model" });
    await router.navigate("/models");
    expect(confirm).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe("/models");
  });

  it("shows Model not found with a way back on a 404", async () => {
    vi.spyOn(api.models, "get").mockRejectedValue(new ApiError(404, "not found", null, null));
    renderAt("/models/nope-nope/edit");
    expect(await screen.findByRole("heading", { name: "Model not found" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to models" }).getAttribute("href")).toBe("/models");
  });

  it("shows a fetch error with Retry", async () => {
    const get = vi.spyOn(api.models, "get").mockRejectedValueOnce(new Error("offline"));
    renderAt();
    expect(await screen.findByText("offline")).toBeTruthy();
    get.mockResolvedValue(user);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { name: "Edit model" })).toBeTruthy();
  });

  it("shows the empty state when a model has no groups left", async () => {
    vi.spyOn(api.models, "get").mockResolvedValue(user);
    renderAt();
    await screen.findByRole("heading", { name: "Edit model" });
    fireEvent.click(screen.getByRole("button", { name: "Remove group lan" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove group sfp" }));
    expect(screen.getByText("Add a port group to start")).toBeTruthy();
    expect(save().disabled).toBe(true);
    expect(ports()).toBe(0);
    fireEvent.click(screen.getAllByRole("button", { name: "Add group" })[1]);
    expect(screen.queryByText("Add a port group to start")).toBeNull();
    expect(ports()).toBe(8);
  });
});
