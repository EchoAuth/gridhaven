import type { ComponentType } from "react";
import {
  AlertsIcon,
  BackupsIcon,
  CanvasIcon,
  ConfigsIcon,
  DiscoveryIcon,
  DocsIcon,
  DomainsIcon,
  ExposureIcon,
  FleetIcon,
  FloorPlanIcon,
  HardwareIcon,
  HealthIcon,
  ImportIcon,
  IpIcon,
  LogsIcon,
  MediaIcon,
  ModelsIcon,
  PowerIcon,
  RackIcon,
  ServicesIcon,
  SettingsIcon,
  UpdatesIcon,
} from "../icons/nav";

export type NavItem = { to: string; label: string; Icon: ComponentType; keywords?: string[] };
export type NavGroup = { id: string; label: string; items: NavItem[] };

export const NAV_GROUPS: NavGroup[] = [
  {
    id: "map",
    label: "Map",
    items: [
      { to: "/canvas", label: "Canvas", Icon: CanvasIcon, keywords: ["diagram", "topology"] },
      { to: "/racks", label: "Racks", Icon: RackIcon, keywords: ["cabinet", "units"] },
      { to: "/floor-plans", label: "Floor plans", Icon: FloorPlanIcon, keywords: ["rooms", "layout"] },
    ],
  },
  {
    id: "monitor",
    label: "Monitor",
    items: [
      { to: "/services", label: "Services", Icon: ServicesIcon, keywords: ["uptime", "checks"] },
      { to: "/health", label: "Health", Icon: HealthIcon, keywords: ["status", "problems"] },
      { to: "/fleet", label: "Fleet", Icon: FleetIcon, keywords: ["agents", "vps", "hosts"] },
      { to: "/alerts", label: "Alerts", Icon: AlertsIcon, keywords: ["notifications", "targets"] },
      { to: "/logs", label: "Logs", Icon: LogsIcon, keywords: ["syslog", "events"] },
    ],
  },
  {
    id: "inventory",
    label: "Inventory",
    items: [
      { to: "/models", label: "Models", Icon: ModelsIcon, keywords: ["device types", "catalog"] },
      { to: "/hardware", label: "Hardware", Icon: HardwareIcon, keywords: ["specs", "cpu", "ram", "storage"] },
      { to: "/backups", label: "Backups", Icon: BackupsIcon, keywords: ["jobs"] },
      { to: "/power", label: "Power", Icon: PowerIcon, keywords: ["ups", "battery"] },
      { to: "/updates", label: "Updates", Icon: UpdatesIcon, keywords: ["firmware", "security"] },
      { to: "/configs", label: "Configs", Icon: ConfigsIcon, keywords: ["snapshots"] },
      { to: "/media", label: "Media", Icon: MediaIcon, keywords: ["photos", "files"] },
    ],
  },
  {
    id: "network",
    label: "Network",
    items: [
      { to: "/ip", label: "IP addresses", Icon: IpIcon, keywords: ["subnets", "dhcp"] },
      { to: "/domains", label: "Domains", Icon: DomainsIcon, keywords: ["dns"] },
      { to: "/exposure", label: "Exposure", Icon: ExposureIcon, keywords: ["tunnel", "public"] },
      { to: "/discovery", label: "Discovery", Icon: DiscoveryIcon, keywords: ["scan", "proxmox"] },
      { to: "/import", label: "Import", Icon: ImportIcon, keywords: ["csv", "file"] },
    ],
  },
  {
    id: "knowledge",
    label: "Knowledge",
    items: [{ to: "/docs", label: "Docs", Icon: DocsIcon, keywords: ["wiki", "notes"] }],
  },
  {
    id: "system",
    label: "System",
    items: [{ to: "/settings", label: "Settings", Icon: SettingsIcon, keywords: ["token", "theme", "share"] }],
  },
];

export const NAV: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);

export const SHARE_NAV = new Set(["/canvas", "/docs"]);
