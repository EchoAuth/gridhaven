import type { FloorPin, FloorPlan } from "../api/types";

export function pin(over: Partial<FloorPin> = {}): FloorPin {
  return {
    id: 1,
    floor_plan_id: 1,
    node_id: 10,
    rack_id: null,
    x: 0.25,
    y: 0.5,
    label: "",
    target_label: "nas-01",
    target_type: "node",
    node_type: "nas",
    status: "up",
    ...over,
  };
}

export function plan(pins: FloorPin[] = [], over: Partial<FloorPlan> = {}): FloorPlan {
  return {
    id: 1,
    canvas_id: 2,
    name: "Ground floor",
    notes: "",
    has_image: true,
    image_url: "/api/floor-plans/1/image?v=1",
    image_mime: "image/png",
    image_width: 800,
    image_height: 400,
    pins,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-02T00:00:00Z",
    ...over,
  };
}
