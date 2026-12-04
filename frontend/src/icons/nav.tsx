import type { SVGProps } from "react";
import { Icon } from "./Icon";

export const CanvasIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <circle cx="5" cy="5" r="2" />
    <circle cx="15" cy="5" r="2" />
    <circle cx="10" cy="15" r="2" />
    <path d="M7 5h6M6 6.8l3 6.4M14 6.8l-3 6.4" />
  </Icon>
);

export const DiscoveryIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <circle cx="9" cy="9" r="5" />
    <path d="M13 13l4 4" />
  </Icon>
);

export const DocsIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <path d="M5 2.5h7l3 3v12H5z" />
    <path d="M12 2.5v3h3M7.5 10h5M7.5 13h5" />
  </Icon>
);

export const ModelsIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <rect x="2.5" y="6" width="15" height="8" rx="1.5" />
    <path d="M5.5 9h1.5v2H5.5zM9.25 9h1.5v2h-1.5zM13 9h1.5v2H13z" />
  </Icon>
);

export const SettingsIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <path d="M3 5.5h8M15 5.5h2M3 14.5h2M9 14.5h8" />
    <circle cx="13" cy="5.5" r="2" />
    <circle cx="7" cy="14.5" r="2" />
  </Icon>
);

export const SunIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <circle cx="10" cy="10" r="3.5" />
    <path d="M10 2v2M10 16v2M2 10h2M16 10h2M4.3 4.3l1.4 1.4M14.3 14.3l1.4 1.4M4.3 15.7l1.4-1.4M14.3 5.7l1.4-1.4" />
  </Icon>
);

export const MoonIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <path d="M16.5 11.5A6.5 6.5 0 018.5 3.5a6.5 6.5 0 108 8z" />
  </Icon>
);

export const MenuIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <path d="M3 5.5h14M3 10h14M3 14.5h14" />
  </Icon>
);

export const CloseIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <path d="M5 5l10 10M15 5L5 15" />
  </Icon>
);

export const SearchIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <circle cx="9" cy="9" r="5" />
    <path d="M13 13l4 4" />
  </Icon>
);

export const CommandIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <path d="M7 7V5a2 2 0 1 0-2 2h10a2 2 0 1 0-2-2v10a2 2 0 1 0 2-2H5a2 2 0 1 0 2 2z" />
  </Icon>
);

export const ExportIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <path d="M10 12.5V3M6.5 6.5L10 3l3.5 3.5" />
    <path d="M4 11v5.5h12V11" />
  </Icon>
);

export const ImportIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <path d="M10 3v9.5M6.5 9L10 12.5 13.5 9" />
    <path d="M3.5 12v4.5h13V12" />
  </Icon>
);

export const ThemeIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <circle cx="10" cy="10" r="7" />
    <path d="M10 3a7 7 0 0 1 0 14z" fill="currentColor" />
  </Icon>
);

export const CheckIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <path d="M4.5 10.5l3.5 3.5 7.5-8" />
  </Icon>
);

export const UndoIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon width={16} height={16} {...p}>
    <path d="M7.5 4.5 3.5 8.5l4 4" />
    <path d="M3.5 8.5h8a4 4 0 0 1 0 8H8" />
  </Icon>
);

export const RedoIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon width={16} height={16} {...p}>
    <path d="M12.5 4.5l4 4-4 4" />
    <path d="M16.5 8.5h-8a4 4 0 0 0 0 8H12" />
  </Icon>
);

const Icon16 = ({ children, ...p }: SVGProps<SVGSVGElement>) => (
  <Icon viewBox="0 0 16 16" width={16} height={16} {...p}>
    {children}
  </Icon>
);

export const AlignLeftIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon16 {...p}>
    <path d="M2.5 2v12" />
    <rect x="5.5" y="3.5" width="8" height="3" rx="0.5" />
    <rect x="5.5" y="9.5" width="5" height="3" rx="0.5" />
  </Icon16>
);

export const AlignCenterIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon16 {...p}>
    <path d="M8 2v12" />
    <rect x="3.5" y="3.5" width="9" height="3" rx="0.5" />
    <rect x="5" y="9.5" width="6" height="3" rx="0.5" />
  </Icon16>
);

export const AlignRightIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon16 {...p}>
    <path d="M13.5 2v12" />
    <rect x="2.5" y="3.5" width="8" height="3" rx="0.5" />
    <rect x="5.5" y="9.5" width="5" height="3" rx="0.5" />
  </Icon16>
);

export const AlignTopIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon16 {...p}>
    <path d="M2 2.5h12" />
    <rect x="3.5" y="5.5" width="3" height="8" rx="0.5" />
    <rect x="9.5" y="5.5" width="3" height="5" rx="0.5" />
  </Icon16>
);

export const AlignMiddleIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon16 {...p}>
    <path d="M2 8h12" />
    <rect x="3.5" y="3.5" width="3" height="9" rx="0.5" />
    <rect x="9.5" y="5" width="3" height="6" rx="0.5" />
  </Icon16>
);

export const AlignBottomIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon16 {...p}>
    <path d="M2 13.5h12" />
    <rect x="3.5" y="2.5" width="3" height="8" rx="0.5" />
    <rect x="9.5" y="5.5" width="3" height="5" rx="0.5" />
  </Icon16>
);

export const DistributeHIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon16 {...p}>
    <path d="M2.5 2v12M13.5 2v12" />
    <rect x="6.5" y="4.5" width="3" height="7" rx="0.5" />
  </Icon16>
);

export const DistributeVIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon16 {...p}>
    <path d="M2 2.5h12M2 13.5h12" />
    <rect x="4.5" y="6.5" width="7" height="3" rx="0.5" />
  </Icon16>
);

export const ServicesIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <circle cx="4.5" cy="5" r="1.25" />
    <circle cx="4.5" cy="10" r="1.25" />
    <circle cx="4.5" cy="15" r="1.25" />
    <path d="M8.5 5h8M8.5 10h8M8.5 15h5" />
  </Icon>
);

export const PlayIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <path d="M7 4.5v11l8.5-5.5z" />
  </Icon>
);

export const HealthIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <path d="M2.5 10.5h3.5l2-5 3 9 2-4h4.5" />
  </Icon>
);

export const FleetIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <rect x="3" y="3" width="14" height="4" rx="1" />
    <rect x="3" y="9" width="14" height="4" rx="1" />
    <path d="M6 5h1M6 11h1M3 16h14" />
  </Icon>
);

export const AlertsIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <path d="M5 8a5 5 0 0 1 10 0c0 4 1.5 5 1.5 5h-13S5 12 5 8z" />
    <path d="M8.5 16.5h3" />
  </Icon>
);

export const RackIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <rect x="4" y="2.5" width="12" height="15" rx="1.5" />
    <path d="M4 7.5h12M4 12.5h12M7 5h1M7 10h1M7 15h1" />
  </Icon>
);

export const FloorPlanIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <path d="M3 3.5h14v13H3z" />
    <path d="M3 9h5M11 3.5V7M11 11.5v5M11 11.5h6" />
    <circle cx="7" cy="13.5" r="1" fill="currentColor" stroke="none" />
  </Icon>
);

export const IpIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <rect x="2.5" y="3.5" width="15" height="4.5" rx="1" />
    <rect x="2.5" y="12" width="15" height="4.5" rx="1" />
    <path d="M5.5 5.75h2M5.5 14.25h2M10.5 8v4M13.5 8v4" />
  </Icon>
);

export const DomainsIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <circle cx="10" cy="10" r="7.5" />
    <path d="M2.5 10h15M10 2.5c2.2 2.2 3.2 4.7 3.2 7.5S12.2 15.3 10 17.5C7.8 15.3 6.8 12.8 6.8 10S7.8 4.7 10 2.5Z" />
  </Icon>
);

export const ExposureIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <rect x="2.5" y="11" width="15" height="6" rx="1" />
    <path d="M5.5 14h2M10 11V4.5M6.8 7.2 10 4l3.2 3.2" />
  </Icon>
);

export const WarningIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <path d="M10 3 17.5 16.5h-15L10 3Z" />
    <path d="M10 8.5v3.5M10 14.25v.01" />
  </Icon>
);

export const BackupsIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <ellipse cx="10" cy="5" rx="6.5" ry="2.5" />
    <path d="M3.5 5v5c0 1.4 2.9 2.5 6.5 2.5M3.5 10v5c0 1.4 2.9 2.5 6.5 2.5" />
    <path d="M16.5 5v3M16 13.5a3 3 0 1 0 1 2.2M16 17v-1.5h-1.5" />
  </Icon>
);

export const PowerIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <rect x="3" y="4.5" width="14" height="11" rx="1.5" />
    <path d="M10.8 6.8 8 10.2h4L9.2 13.5" />
  </Icon>
);

export const UpdatesIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <path d="M10 13V3.5M6.2 7.2 10 3.5l3.8 3.7" />
    <path d="M3.5 12.5v4h13v-4" />
  </Icon>
);

export const ConfigsIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <path d="M5 2.5h7l3 3v12H5z" />
    <path d="M12 2.5v3h3M7.5 9.5l-1.5 1.5 1.5 1.5M12.5 9.5l1.5 1.5-1.5 1.5M10.5 8.5l-1 5" />
  </Icon>
);

export const LogsIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <rect x="3" y="3.5" width="14" height="13" rx="1.5" />
    <path d="M6 7.5h1M9 7.5h5M6 10.5h1M9 10.5h3.5M6 13.5h1M9 13.5h5" />
  </Icon>
);

export const MediaIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <path d="M3.5 3.5h9l4 4v9h-13z" />
    <path d="M12.5 3.5v4h4M6 14l3-3.5 2 2 1.5-1.5 2 3" />
  </Icon>
);

export const HardwareIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <rect x="5" y="5" width="10" height="10" rx="1.5" />
    <rect x="8" y="8" width="4" height="4" />
    <path d="M8 2.5v2.5M12 2.5v2.5M8 15v2.5M12 15v2.5M2.5 8H5M2.5 12H5M15 8h2.5M15 12h2.5" />
  </Icon>
);
