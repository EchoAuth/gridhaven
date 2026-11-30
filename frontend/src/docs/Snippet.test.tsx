import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import Snippet from "./Snippet";

afterEach(cleanup);

describe("Snippet", () => {
  it("renders marks as mark elements", () => {
    const { container } = render(<p><Snippet text="the <mark>rout</mark>er is up" /></p>);
    const marks = container.querySelectorAll("mark");
    expect(marks).toHaveLength(1);
    expect(marks[0].textContent).toBe("rout");
    expect(container.textContent).toBe("the router is up");
  });

  it("renders other markup as literal text", () => {
    const { container } = render(<p><Snippet text="<script>x</script> <mark>a</mark>" /></p>);
    expect(container.querySelector("script")).toBeNull();
    expect(container.textContent).toContain("<script>x</script>");
    expect(container.querySelectorAll("mark")).toHaveLength(1);
  });
});
