import { ViewportPortal } from "@xyflow/react";
import type { Guide } from "./snapGuides";

export function AlignmentGuides({ guides }: { guides: Guide[] }) {
  if (guides.length === 0) return null;
  return (
    <ViewportPortal>
      {guides.map((g) => (
        <div
          key={g.axis}
          className="align-guide"
          aria-hidden="true"
          style={
            g.axis === "x"
              ? { transform: `translate(${g.pos}px, ${g.from}px)`, width: 1, height: g.to - g.from }
              : { transform: `translate(${g.from}px, ${g.pos}px)`, width: g.to - g.from, height: 1 }
          }
        />
      ))}
    </ViewportPortal>
  );
}
