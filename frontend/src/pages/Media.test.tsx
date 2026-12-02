import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "../api/client";
import type { MediaFile, MediaSummary } from "../api/types";
import { setupOps } from "../ops/testSetup";
import { expectNoA11yViolations } from "../test/a11y";
import Media from "./Media";

const media = (over: Partial<MediaFile> = {}): MediaFile => ({
  id: 1,
  node_id: 10,
  node_name: "nas-01",
  kind: "photo",
  title: "Front of rack",
  original_name: "rack.jpg",
  mime: "image/jpeg",
  size_bytes: 2048,
  sha256: "a".repeat(64),
  created_at: new Date(Date.now() - 3 * 86_400_000).toISOString(),
  url: "/api/media/1/file",
  ...over,
});

const manual = (over: Partial<MediaFile> = {}): MediaFile =>
  media({
    id: 2,
    kind: "manual",
    title: "Install guide",
    original_name: "guide.pdf",
    mime: "application/pdf",
    url: "/api/media/2/file",
    ...over,
  });

const other = media({ id: 3, node_id: 11, node_name: "pve-01", title: "Cabling", url: "/api/media/3/file" });

const summary: MediaSummary = { total_files: 12, total_bytes: 40_000_000, photos: 9, manuals: 3, devices_with_media: 4 };

const uploadForm = () => within(screen.getByRole("form", { name: "Upload media" }));

const render = (entry = "/media") => setupOps("/media", Media, entry, () => undefined);

beforeEach(() => {
  vi.spyOn(api, "mediaSummary").mockResolvedValue(summary);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Media", () => {
  it("shows the summary line with the file, device and size counts", async () => {
    vi.spyOn(api, "listMedia").mockResolvedValue([media()]);
    render();
    expect(await screen.findByText("12 files, 4 devices, 38.1 MiB")).toBeTruthy();
  });

  it("groups files by device with photo tiles and manual links", async () => {
    vi.spyOn(api, "listMedia").mockResolvedValue([other, manual(), media()]);
    render();
    const nas = within(await screen.findByRole("region", { name: /nas-01/ }));
    const img = nas.getByRole("img", { name: "Front of rack" }) as HTMLImageElement;
    expect(img.getAttribute("src")).toBe("/api/media/1/file");
    expect(img.getAttribute("loading")).toBe("lazy");
    const link = nas.getByRole("link", { name: "Install guide" });
    expect(link.getAttribute("href")).toBe("/api/media/2/file");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener");
    expect(nas.getByText(/guide\.pdf/)).toBeTruthy();
    const names = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(names).toEqual(["nas-012 files", "pve-011 file"]);
  });

  it("shows a loading skeleton, then an error with a Retry that refetches", async () => {
    const list = vi
      .spyOn(api, "listMedia")
      .mockRejectedValueOnce(new ApiError(500, "boom", "boom"))
      .mockResolvedValue([media()]);
    render();
    expect(screen.getAllByRole("status")[0].textContent).toContain("Loading media");
    expect((await screen.findByRole("alert")).textContent).toContain("boom");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("img", { name: "Front of rack" })).toBeTruthy();
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("shows the empty state with an Upload button", async () => {
    vi.spyOn(api, "listMedia").mockResolvedValue([]);
    render();
    expect(await screen.findByText(/No photos or manuals yet\. Upload a rack photo or a PDF manual for a device\./)).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Upload" }).length).toBeGreaterThan(0);
  });

  it("shows the filtered empty state and clears the filters", async () => {
    const list = vi.spyOn(api, "listMedia").mockResolvedValue([]);
    render("/media?kind=manual");
    expect(await screen.findByText("No media matches these filters")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({}));
  });

  it("sends the kind filter to listMedia and reflects it in the control", async () => {
    const list = vi.spyOn(api, "listMedia").mockResolvedValue([media()]);
    render();
    await screen.findByRole("img", { name: "Front of rack" });
    expect(list).toHaveBeenCalledWith({});
    fireEvent.click(screen.getByRole("button", { name: "Photos" }));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ kind: "photo" }));
    expect(screen.getByRole("button", { name: "Photos" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("sends the device filter", async () => {
    const list = vi.spyOn(api, "listMedia").mockResolvedValue([media()]);
    render("/media?node=10");
    await waitFor(() => expect(list).toHaveBeenCalledWith({ node_id: 10 }));
  });

  it("opens the upload panel from ?upload=1 with focus on the device select", async () => {
    vi.spyOn(api, "listMedia").mockResolvedValue([media()]);
    render("/media?upload=1");
    const select = await screen.findByRole("form", { name: "Upload media" }).then((f) => within(f).getByLabelText("Device"));
    expect(document.activeElement).toBe(select);
    const file = uploadForm().getByLabelText("File") as HTMLInputElement;
    expect(file.getAttribute("accept")).toBe("image/png,image/jpeg,image/webp,application/pdf");
  });

  it("uploads a file and shows the new item", async () => {
    vi.spyOn(api, "listMedia").mockResolvedValue([media()]);
    const fresh = media({ id: 9, title: "Back panel", url: "/api/media/9/file" });
    const up = vi.spyOn(api, "uploadMedia").mockResolvedValue(fresh);
    render("/media?upload=1");
    await screen.findByRole("img", { name: "Front of rack" });
    const file = new File(["x"], "back.png", { type: "image/png" });
    await uploadForm().findByRole("option", { name: "pve-01" });
    fireEvent.change(uploadForm().getByLabelText("Device"), { target: { value: "10" } });
    fireEvent.change(uploadForm().getByLabelText("File"), { target: { files: [file] } });
    fireEvent.change(uploadForm().getByLabelText("Title (optional)"), { target: { value: "Back panel" } });
    fireEvent.click(uploadForm().getByRole("button", { name: "Upload" }));
    expect(await screen.findByRole("img", { name: "Back panel" })).toBeTruthy();
    expect(up).toHaveBeenCalledWith(10, file, "Back panel");
  });

  it("disables the button while uploading", async () => {
    vi.spyOn(api, "listMedia").mockResolvedValue([media()]);
    vi.spyOn(api, "uploadMedia").mockReturnValue(new Promise(() => {}));
    render("/media?upload=1");
    await screen.findByRole("img", { name: "Front of rack" });
    await uploadForm().findByRole("option", { name: "pve-01" });
    fireEvent.change(uploadForm().getByLabelText("Device"), { target: { value: "10" } });
    fireEvent.change(uploadForm().getByLabelText("File"), { target: { files: [new File(["x"], "a.png")] } });
    fireEvent.click(uploadForm().getByRole("button", { name: "Upload" }));
    const busy = (await uploadForm().findByRole("button", { name: "Uploading..." })) as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
  });

  it("says Already uploaded and does not duplicate the tile", async () => {
    vi.spyOn(api, "listMedia").mockResolvedValue([media()]);
    vi.spyOn(api, "uploadMedia").mockResolvedValue(media());
    render("/media?upload=1");
    await screen.findByRole("img", { name: "Front of rack" });
    await uploadForm().findByRole("option", { name: "pve-01" });
    fireEvent.change(uploadForm().getByLabelText("Device"), { target: { value: "10" } });
    fireEvent.change(uploadForm().getByLabelText("File"), { target: { files: [new File(["x"], "rack.jpg")] } });
    fireEvent.click(uploadForm().getByRole("button", { name: "Upload" }));
    expect(await screen.findByText("Already uploaded")).toBeTruthy();
    expect(screen.getAllByRole("img", { name: "Front of rack" }).length).toBe(1);
  });

  it("shows the 415 message inline", async () => {
    vi.spyOn(api, "listMedia").mockResolvedValue([media()]);
    vi.spyOn(api, "uploadMedia").mockRejectedValue(new ApiError(415, "Unsupported", "Unsupported"));
    render("/media?upload=1");
    await screen.findByRole("img", { name: "Front of rack" });
    await uploadForm().findByRole("option", { name: "pve-01" });
    fireEvent.change(uploadForm().getByLabelText("Device"), { target: { value: "10" } });
    fireEvent.change(uploadForm().getByLabelText("File"), { target: { files: [new File(["x"], "a.gif")] } });
    fireEvent.click(uploadForm().getByRole("button", { name: "Upload" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Only PNG, JPEG, WebP or PDF files");
  });

  it("renames inline on Enter and cancels on Escape", async () => {
    vi.spyOn(api, "listMedia").mockResolvedValue([media()]);
    const upd = vi.spyOn(api, "updateMedia").mockResolvedValue(media({ title: "Rack, front" }));
    render();
    await screen.findByRole("img", { name: "Front of rack" });
    fireEvent.click(screen.getByRole("button", { name: "Rename Front of rack" }));
    const input = screen.getByRole("textbox", { name: /New title/ });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("textbox", { name: /New title/ })).toBeNull();
    expect(upd).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Rename Front of rack" }));
    const again = screen.getByRole("textbox", { name: /New title/ });
    fireEvent.change(again, { target: { value: "Rack, front" } });
    fireEvent.keyDown(again, { key: "Enter" });
    expect(await screen.findByRole("img", { name: "Rack, front" })).toBeTruthy();
    expect(upd).toHaveBeenCalledWith(1, { title: "Rack, front" });
  });

  it("refuses an empty title", async () => {
    vi.spyOn(api, "listMedia").mockResolvedValue([media()]);
    const upd = vi.spyOn(api, "updateMedia");
    render();
    await screen.findByRole("img", { name: "Front of rack" });
    fireEvent.click(screen.getByRole("button", { name: "Rename Front of rack" }));
    const input = screen.getByRole("textbox", { name: /New title/ });
    fireEvent.change(input, { target: { value: "  " } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect((await screen.findByRole("alert")).textContent).toContain("1 to 200");
    expect(upd).not.toHaveBeenCalled();
  });

  it("deletes after a confirm step and removes the item", async () => {
    vi.spyOn(api, "listMedia").mockResolvedValue([media(), manual()]);
    const del = vi.spyOn(api, "deleteMedia").mockResolvedValue(undefined);
    render();
    await screen.findByRole("img", { name: "Front of rack" });
    fireEvent.click(screen.getByRole("button", { name: "Delete Front of rack" }));
    expect(del).not.toHaveBeenCalled();
    const group = within(screen.getByRole("group", { name: "Confirm delete Front of rack" }));
    expect(group.getByText("Delete Front of rack?")).toBeTruthy();
    fireEvent.click(group.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByRole("img", { name: "Front of rack" })).toBeNull());
    expect(del).toHaveBeenCalledWith(1);
    expect(screen.getByRole("link", { name: "Install guide" })).toBeTruthy();
  });

  it("has no accessibility violations", async () => {
    vi.spyOn(api, "listMedia").mockResolvedValue([other, manual(), media()]);
    const { container } = render("/media?upload=1");
    await screen.findByRole("img", { name: "Front of rack" });
    await expectNoA11yViolations(container);
  });
});
