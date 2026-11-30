import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { RouterProvider, createMemoryRouter, useLocation } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CanvasSwitcher } from "./CanvasSwitcher";

const canvas = (id: number, name: string) => ({
  id,
  name,
  description: "",
  is_default: false,
  viewport: { x: 0, y: 0, zoom: 1 },
  node_count: 0,
  link_count: 0,
  created_at: "",
  updated_at: "",
});

function Where() {
  return <output data-testid="loc">{useLocation().pathname}</output>;
}

function mount(list: Promise<unknown>) {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockReturnValue(
      list.then((body) => ({
        ok: true,
        status: 200,
        statusText: "",
        json: () => Promise.resolve(body),
      })),
    ),
  );
  const router = createMemoryRouter(
    [
      {
        path: "/canvas/:id",
        element: (
          <>
            <CanvasSwitcher currentId={1} name="Home lab" />
            <Where />
          </>
        ),
      },
    ],
    { initialEntries: ["/canvas/1"] },
  );
  render(<RouterProvider router={router} />);
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("CanvasSwitcher", () => {
  it("lists canvases and navigates on change", async () => {
    mount(Promise.resolve([canvas(1, "Home lab"), canvas(2, "Office")]));
    const select = (await screen.findByRole("combobox", {
      name: "Canvas",
    })) as HTMLSelectElement;
    await screen.findByRole("option", { name: "Office" });
    expect(select.disabled).toBe(false);
    expect(select.value).toBe("1");
    fireEvent.change(select, { target: { value: "2" } });
    expect((await screen.findByTestId("loc")).textContent).toBe("/canvas/2");
  });

  it("is disabled with one Loading option while loading", () => {
    mount(new Promise(() => {}));
    const select = screen.getByRole("combobox", {
      name: "Canvas",
    }) as HTMLSelectElement;
    expect(select.disabled).toBe(true);
    expect(select.options).toHaveLength(1);
    expect(select.options[0].textContent).toBe("Loading…");
  });

  it("stays rendered but disabled with a single canvas", async () => {
    mount(Promise.resolve([canvas(1, "Home lab")]));
    await screen.findByRole("option", { name: "Home lab" });
    expect(
      (screen.getByRole("combobox", { name: "Canvas" }) as HTMLSelectElement)
        .disabled,
    ).toBe(true);
  });

  it("hides the select on error but keeps the name", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("down")));
    const router = createMemoryRouter(
      [
        {
          path: "/canvas/:id",
          element: <CanvasSwitcher currentId={1} name="Home lab" />,
        },
      ],
      { initialEntries: ["/canvas/1"] },
    );
    render(<RouterProvider router={router} />);
    await vi.waitFor(() => expect(screen.queryByRole("combobox")).toBeNull());
    expect(screen.getByText("Home lab")).toBeTruthy();
  });
});
