export const SAMPLE_CSV =
  "label,type,hostname,ip,mac,zone,parent,notes\npve-02,server,pve-02.lan,192.168.20.14,52:54:00:00:20:14,VLAN 20 Servers,,Proxmox VE standby host.\nvm-media,vm,vm-media.lan,192.168.20.15,,VLAN 20 Servers,pve-02,Jellyfin and the arr stack.\nct-unbound,container,ct-unbound.lan,192.168.20.16,,VLAN 20 Servers,pve-02,Recursive DNS.\ncam-garage,iot,cam-garage.lan,192.168.30.40,52:54:00:00:30:40,VLAN 30 IoT,,Garage camera.\nap-upstairs,ap,ap-upstairs.lan,192.168.1.4,52:54:00:00:01:04,Core,,Second access point.\n";

export const SAMPLE_JSON =
  '{\n  "nodes": [\n    {"label": "pve-02", "type": "server", "hostname": "pve-02.lan", "ip": "192.168.20.14", "mac": "52:54:00:00:20:14", "zone": "VLAN 20 Servers", "notes": "Proxmox VE standby host."},\n    {"label": "vm-media", "type": "vm", "hostname": "vm-media.lan", "ip": "192.168.20.15", "zone": "VLAN 20 Servers", "parent": "pve-02", "notes": "Jellyfin and the arr stack."},\n    {"label": "ct-unbound", "type": "container", "hostname": "ct-unbound.lan", "ip": "192.168.20.16", "zone": "VLAN 20 Servers", "parent": "pve-02", "notes": "Recursive DNS."},\n    {"label": "cam-garage", "type": "iot", "hostname": "cam-garage.lan", "ip": "192.168.30.40", "mac": "52:54:00:00:30:40", "zone": "VLAN 30 IoT", "notes": "Garage camera."},\n    {"label": "ap-upstairs", "type": "ap", "hostname": "ap-upstairs.lan", "ip": "192.168.1.4", "mac": "52:54:00:00:01:04", "zone": "Core", "notes": "Second access point."}\n  ],\n  "links": [\n    {"source": "core-sw", "target": "pve-02", "kind": "ethernet", "label": "trunk"},\n    {"source": "core-sw", "target": "ap-upstairs", "kind": "ethernet", "label": "PoE"},\n    {"source": "ap-upstairs", "target": "cam-garage", "kind": "wifi", "label": "2.4 GHz"}\n  ]\n}\n';

export const MAX_BYTES = 1024 * 1024;

export const byteSize = (s: string) => new Blob([s]).size;

export const formatBytes = (n: number) =>
  n < 1024
    ? `${n} B`
    : n < MAX_BYTES
      ? `${(n / 1024).toFixed(1)} KB`
      : `${(n / MAX_BYTES).toFixed(2)} MB`;

export const detectFormat = (content: string): "csv" | "json" => {
  const c = content.trimStart()[0];
  return c === "[" || c === "{" ? "json" : "csv";
};
