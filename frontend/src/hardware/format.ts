import type { StorageHealth, StorageKind } from "../api/types";

export const KIND_LABEL: Record<StorageKind, string> = {
  nvme: "NVMe",
  sata_ssd: "SATA SSD",
  hdd: "HDD",
  emmc: "eMMC",
  other: "Other",
};

export const HEALTH_LABEL: Record<StorageHealth, string> = {
  ok: "OK",
  warn: "Warning",
  failed: "Failed",
  unknown: "Unknown",
};

export const sizeText = (gb: number): string =>
  gb >= 1000 ? `${Number((gb / 1000).toFixed(2))} TB` : `${gb} GB`;

export const gbpsText = (mbps: number): string =>
  mbps >= 1000 ? `${Number((mbps / 1000).toFixed(2))} Gbps` : `${mbps} Mbps`;
