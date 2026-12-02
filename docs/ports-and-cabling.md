# Ports and cabling

Gridhaven can show the real front panel of a device, what is plugged into each port, and the
cables between devices. This guide covers device models, the port view, cables, bonds, observation
ingest, SNMP polling and unresolved neighbours. For the full route list see [api.md](api.md).

## Device models and front panels

A model describes a kind of device: its vendor, name, kind, height in rack units and its port
groups. Gridhaven draws the front panel from the groups. Browse them on the Models page
(`/models`; see [pages.md](pages.md#models)).

- Built-in models ship with Gridhaven and are read-only.
- Custom models live in the database. Clone any model to edit a copy, create one from scratch, or
  import one from YAML (up to 64 KiB). Download any model as YAML.
- A model holds 1 to 96 ports. Kinds are `switch`, `router`, `firewall`, `ap`, `patch_panel`,
  `nas`, `server` and `mini_pc`.

A port group sets one row of identical ports:

| Field | Meaning |
| --- | --- |
| `id` | Group name, used in port keys. |
| `type` | `rj45`, `sfp`, `sfp_plus`, `sfp28`, `qsfp`, `console`, `mgmt` or `usb`. |
| `count`, `start` | How many ports and the first number. |
| `rows` | 1 to 4 rows on the panel. |
| `numbering` | `sequential`, or `odd_top` (odd numbers on the top row). |
| `speed_mbps` | Nominal speed. |
| `poe` | PoE-capable ports as a range list, for example `1-4,7`. |

A port is named by a key of the form `group:number`, for example `lan:3`. A device uses a model
when you set its model on the device form. A model in use cannot be deleted. Without a model a
device has no ports and no cables.

## The port view

Open a device on the Canvas and look at its Ports section. It lists one row per model port with
state (`up`, `down`, `disabled`, `unknown`), speed, PoE draw, VLANs, a description and what is
connected. The front panel paints each port as known, unidentified or no link:

- known: a connected device is identified.
- unidentified: the port is up, or a MAC address was seen on it, but no device is matched.
- no link: nothing is known.

### How sources merge

Every fact about a port has a source. Several sources can describe the same port. Gridhaven keeps
all of them and shows the merged row. For each field, the first source with a value wins, in this
order:

| Rank | Source | Comes from |
| --- | --- | --- |
| 1 | `cable` | A cable you drew. See [Cables](#cables). |
| 2 | `manual` | You, in the port editor. |
| 3 | `lldp` | LLDP neighbours, from ingest or SNMP. |
| 4 | `cdp` | CDP neighbours, from ingest. |
| 5 | `snmp` | Interface status and speed from SNMP. |
| 6 | `mac` | MAC address tables, from ingest or SNMP. |
| 7 | `arp` | ARP tables, from ingest. |

For `state`, the first source whose state is not `unknown` wins. A manual port that says `down`
beats an SNMP report of `up`. The list of every source, highest first, stays visible in the port
details, so you can see what was overruled.

Observations from lldp, cdp, snmp, mac and arp expire after `GRIDHAVEN_OBSERVATION_TTL_HOURS`
(default 24). Manual and cable entries never expire.

## Cables

A cable joins two ports. Each end is a device, a port key and a side. The side is `front`, or
`rear` on a patch panel.

- Draw a cable from the Cables section of a device. Both devices need a model, both on the same
  canvas, and both ports must be free.
- A cable between two ordinary devices creates one link on the Map and a `cable` source on both
  ports. Deleting the cable removes the link.
- Cables can carry a label and a colour. Renaming a cable renames its link while the link still has
  the automatic label.

### Patch panels

A patch panel has a front and a rear. A cable from a device to the front of a panel port, and
another from the rear of that port to a second device, form one path. When the path is complete,
one link labelled `via <panel>` joins the two end devices. Panels themselves never appear as ends
of a Map link.

### Path trace

The Trace button on a port that has a cable follows its cable from the front, through any patch panels, to the far end. It
stops after 16 hops. The result lists each hop and says whether the path is complete. It is
incomplete when the path runs out at a port with no cable.

## Bonds

A bond (a LAG or link aggregate) groups cables that run directly between the same two devices.

- Create a bond from at least two cables, and set a name and a mode: `lacp`, `static` or
  `active-backup`. All the cables must join the same two devices. Cables to patch panels cannot be
  bonded.
- The bond replaces the members' own links with one Map link labelled `<name> (<n>x)`.
- Remove a cable from the bond, or delete the bond, and each member gets its own link back.
- Deleting a member cable removes it from its bond. Below 2 members, the bond is dissolved.
- You cannot delete a bond's link from the Map. Delete the bond instead.

## Observation ingest

Your own script can post what a device reports. For LLDP, CDP, MAC and ARP data, send a batch to
the node's ingest endpoint. The device needs a model, and each item names a port by key or by the
model's port label.

```sh
curl -X POST http://localhost:8080/api/nodes/12/ports/observations \
  -H "Authorization: Bearer <your-api-token>" \
  -H "Content-Type: application/json" \
  -d '{
    "source": "lldp",
    "replace": true,
    "items": [
      {"port": "lan:3", "state": "up", "speed_mbps": 1000,
       "chassis_id": "02:00:5e:10:00:01", "port_id": "lan:1",
       "name": "core-sw", "ip": "192.0.2.10"}
    ]
  }'
```

The answer counts what happened: `accepted`, `resolved`, `unresolved`, `removed` and a list of
`rejected` items with the reason. Items whose port is not in the model are rejected and the rest
are applied.

- A batch has 1 to 1024 items and one source: `lldp`, `cdp`, `mac` or `arp`.
- Rows upsert by node, port and source. With `replace` true, rows of that source for ports missing
  from the batch are deleted.
- Gridhaven matches the neighbour to a device on the same canvas by chassis MAC, any listed MAC,
  IP, then hostname or label. `port_id` picks the peer's port.
- Invalid MAC addresses are dropped.
- Errors: 404 for an unknown node, 409 for a node without a model, 422 for another source.

## SNMP

Gridhaven can poll a device over SNMP. It only reads: it uses GET-NEXT walks and never writes to a
device.

Set it up from the SNMP section of the device drawer:

1. Choose version 2c or 3.
2. Leave the host blank to use the device's IP, or set one. The default port is 161.
3. For 2c, enter the community. For 3, enter the user, an auth protocol (`none`, `sha` or `sha256`)
   and key, and a privacy protocol (`none`, `aes` or `aes256`) and key. Keys are 8 to 64
   characters. Privacy needs authentication.
4. Set the interval (60 to 86400 seconds, default 300) and the timeout (0.5 to 30 seconds).
5. Save, then use "Test" and "Poll now".

Credentials are encrypted with a key derived from `GRIDHAVEN_SECRET_KEY`. They are never returned
by the API and never appear in logs or errors. The form only shows that a secret is set. Leave a
secret field empty to keep the stored one. If you change `GRIDHAVEN_SECRET_KEY`, saved
credentials stop working and you must enter them again.

- **Test** reads the system name and description and counts interfaces. It writes nothing.
- **Poll now** runs a full poll and reports how many ports matched and how many did not.
- Background polling follows the interval. It needs `GRIDHAVEN_SNMP_ENABLED` (default on) and the
  check scheduler, `GRIDHAVEN_CHECKS_ENABLED`. Keep the interval shorter than the observation
  expiry.
- A device that cannot be reached shows the error and the time of the last poll. It is not a
  check failure.

A poll reads interface status, speed and alias, the bridge forwarding tables and LLDP neighbours.
It matches each interface to a model port by `ifName`, then `ifDescr`. A name such as `Gi1/0/3`
falls back to its last number when exactly one model port has that label. Interfaces that match
nothing are listed as unmatched. A poll replaces that device's `snmp`, `lldp` and `mac`
observations only. Manual and cable entries stay.

## Unresolved neighbours

When LLDP, CDP, MAC or SNMP data names a neighbour that matches no device, Gridhaven keeps it as
unresolved. The Canvas lists these in a panel with the port, the source and what was seen: the
name, IP, chassis ID or MAC addresses.

- **Add as device** creates a device on the canvas, prefilled with what the neighbour reported.
  Gridhaven then matches the neighbour on its next resolution pass.
- Any device you create re-resolves the list, so existing rows link to it at once. The API call
  for this is `POST /api/canvases/{canvas_id}/neighbours/resolve`.

Rows that already resolve are not listed, and manual entries never are.
