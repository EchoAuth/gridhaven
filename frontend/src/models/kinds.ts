import type { DeviceKind } from "../api/types";

export const KINDS: DeviceKind[] = ["switch", "router", "firewall", "ap", "patch_panel", "nas", "server", "mini_pc"];

export const KIND_NAMES: Record<DeviceKind, string> = {
  switch: "Switches",
  router: "Routers",
  firewall: "Firewalls",
  ap: "Access points",
  patch_panel: "Patch panels",
  nas: "NAS",
  server: "Servers",
  mini_pc: "Mini PCs",
};

export const KIND_LABELS: Record<DeviceKind, string> = {
  switch: "Switch",
  router: "Router",
  firewall: "Firewall",
  ap: "Access point",
  patch_panel: "Patch panel",
  nas: "NAS",
  server: "Server",
  mini_pc: "Mini PC",
};
