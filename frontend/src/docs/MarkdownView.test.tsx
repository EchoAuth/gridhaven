import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MemoryRouter } from "react-router";
import MarkdownView from "./MarkdownView";

afterEach(cleanup);

describe("MarkdownView", () => {
  it("marks links to missing pages", () => {
    render(
      <MemoryRouter>
        <MarkdownView
          body="[[Ghost]] and [[NAS]]"
          links={[
            { slug: "ghost", title: null, exists: false },
            { slug: "nas", title: "NAS", exists: true },
          ]}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText("Ghost").className).toContain("wikilink--missing");
    expect(screen.getByText("NAS").className).not.toContain("wikilink--missing");
    expect(screen.getByText("NAS").getAttribute("href")).toBe("/docs/nas");
  });

  it("does not render script from body text", () => {
    const { container } = render(
      <MemoryRouter>
        <MarkdownView body={"hi <script>alert(1)</script>"} />
      </MemoryRouter>,
    );
    expect(container.querySelector("script")).toBeNull();
  });

  it("shows a muted note for an empty body", () => {
    render(
      <MemoryRouter>
        <MarkdownView body="  " />
      </MemoryRouter>,
    );
    expect(screen.getByText("Nothing written yet.")).toBeTruthy();
  });
});
