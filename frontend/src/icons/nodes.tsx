import type { ComponentType } from "react";
import type { NodeType } from "../api/types";
import { Icon, type IconProps } from "./Icon";

type Comp = ComponentType<IconProps>;

export const ServerIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="3" y="3" width="14" height="5" rx="1" />
    <rect x="3" y="12" width="14" height="5" rx="1" />
    <path d="M6.5 5.5h4M6.5 14.5h4" />
    <circle cx="14" cy="5.5" r="0.9" fill="currentColor" stroke="none" />
    <circle cx="14" cy="14.5" r="0.9" fill="currentColor" stroke="none" />
  </Icon>
);

export const VmIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="3" y="3" width="14" height="14" rx="2" strokeDasharray="3 2.5" />
    <rect x="7" y="7" width="6" height="6" rx="1" />
  </Icon>
);

export const ContainerIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="3" y="11" width="6" height="6" rx="1" />
    <rect x="11" y="11" width="6" height="6" rx="1" />
    <rect x="7" y="3" width="6" height="6" rx="1" />
  </Icon>
);

export const SwitchIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="2.5" y="6" width="15" height="8" rx="1.5" />
    <path d="M5.5 11v-2M8.5 11v-2M11.5 11v-2M14.5 11v-2" />
    <circle cx="5.5" cy="16.5" r="0.9" fill="currentColor" stroke="none" />
  </Icon>
);

export const RouterIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="10" cy="10" r="2" />
    <path d="M10 2.5v4M8.3 4.2L10 2.5l1.7 1.7" />
    <path d="M10 17.5v-4M8.3 15.8L10 17.5l1.7-1.7" />
    <path d="M2.5 10h4M4.2 8.3L2.5 10l1.7 1.7" />
    <path d="M17.5 10h-4M15.8 8.3L17.5 10l-1.7 1.7" />
  </Icon>
);

export const ApIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6 8a5.5 5.5 0 018 0M3.5 5.5a9 9 0 0113 0" />
    <circle cx="10" cy="11" r="1" fill="currentColor" stroke="none" />
    <path d="M6 17h8M10 12.5V17" />
  </Icon>
);

export const NasIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="3" y="3" width="14" height="14" rx="2" />
    <circle cx="10" cy="8.5" r="3" />
    <circle cx="10" cy="8.5" r="0.6" fill="currentColor" stroke="none" />
    <path d="M6 14.5h5" />
    <circle cx="14" cy="14.5" r="0.9" fill="currentColor" stroke="none" />
  </Icon>
);

export const IotIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="6" y="6" width="8" height="8" rx="1.5" />
    <path d="M8.5 3v3M11.5 3v3M8.5 14v3M11.5 14v3M3 8.5h3M3 11.5h3M14 8.5h3M14 11.5h3" />
  </Icon>
);

export const ServiceIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M10 2.5l6.5 3.75v7.5L10 17.5l-6.5-3.75v-7.5z" />
    <circle cx="10" cy="10" r="0.9" fill="currentColor" stroke="none" />
  </Icon>
);

export const CloudIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5.5 15.5a3.5 3.5 0 01-.4-6.97 5 5 0 019.6-.5A4 4 0 0114.5 15.5z" />
    <path d="M8 12.5h4" />
  </Icon>
);

export const nodeIcons: Record<NodeType, Comp> = {
  server: ServerIcon,
  vm: VmIcon,
  container: ContainerIcon,
  switch: SwitchIcon,
  router: RouterIcon,
  ap: ApIcon,
  nas: NasIcon,
  iot: IotIcon,
  service: ServiceIcon,
};
