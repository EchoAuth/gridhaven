import type { ComponentType } from "react";
import type { LinkKind } from "../api/types";
import { Icon, type IconProps } from "./Icon";

type Comp = ComponentType<IconProps>;

export const EthernetGlyph = (p: IconProps) => (
  <Icon {...p}>
    <path d="M2 10h7" />
    <path d="M9 6.5h7v7H9z" />
    <path d="M11.5 13.5v-2M13.5 13.5v-2M15.5 13.5v-2" />
  </Icon>
);

export const WifiGlyph = (p: IconProps) => (
  <Icon {...p}>
    <path d="M3 8.5a10 10 0 0114 0M5.5 11.5a6.5 6.5 0 019 0M8 14.5a3 3 0 014 0" />
    <circle cx="10" cy="17" r="0.9" fill="currentColor" stroke="none" />
  </Icon>
);

export const VlanGlyph = (p: IconProps) => (
  <Icon {...p}>
    <path d="M2 10h5M13 10h5" />
    <path d="M7 6.5h5.5l2 3.5-2 3.5H7z" />
    <circle cx="9.5" cy="10" r="0.9" fill="currentColor" stroke="none" />
  </Icon>
);

export const VirtualGlyph = (p: IconProps) => (
  <Icon {...p}>
    <path d="M2.5 10h0.01M6.5 10h0.01M10.5 10h0.01M14.5 10h0.01M17.5 10h0.01" strokeWidth={2.5} />
  </Icon>
);

export const linkGlyphs: Record<LinkKind, Comp> = {
  ethernet: EthernetGlyph,
  wifi: WifiGlyph,
  vlan: VlanGlyph,
  virtual: VirtualGlyph,
};
