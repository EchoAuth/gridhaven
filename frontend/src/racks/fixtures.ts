import type { Rack, RackUnit } from "../api/types";

export function unit(over: Partial<RackUnit> = {}): RackUnit {
  const position_u = over.position_u ?? 1;
  const height_u = over.height_u ?? 1;
  return {
    id: 1,
    rack_id: 1,
    node_id: 10,
    node_label: "nas-01",
    node_type: "nas",
    model_slug: null,
    position_u,
    height_u,
    top_u: position_u + height_u - 1,
    face: "front",
    power_draw_w: null,
    ...over,
  };
}

export function rack(units: RackUnit[] = [], height_u = 6): Rack {
  return {
    id: 1,
    canvas_id: 2,
    name: "R1",
    location: "",
    height_u,
    power_budget_w: null,
    notes: "",
    units,
    used_u: 0,
    free_u: height_u,
    power_draw_w: 0,
    power_over_budget: false,
    created_at: "",
    updated_at: "",
  };
}
