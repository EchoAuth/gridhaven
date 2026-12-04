# Pages

The sidebar groups every page of the web app. This guide lists them in the same order. Each page
section says what the page shows, what you can do there, where its data comes from and its route.

Data comes from one of these sources:

- **Manual**: you type it in.
- **Checks**: the built-in ping, TCP and HTTP checks.
- **Scan**: a Discovery scan or a Proxmox import.
- **SNMP**: read-only polling of a device you configured.
- **Plugin ingest**: your own script posts rows to the API. Plugin rows carry the source name you
  chose. Rows you enter by hand have the source `manual` and are never overwritten by ingest.

Most lists have a canvas picker at the top. A canvas is one board of devices; see
[Canvas](#canvas). Share links are read-only and only open the Canvas and Docs pages.

For the matching API routes see [api.md](api.md). Ports, cables and SNMP have their own guide in
[ports-and-cabling.md](ports-and-cabling.md). Alerts are explained in [alerts.md](alerts.md).

## Map

### Canvas

Shows a board of devices with faceplates, typed links and VLAN or zone groups. The canvas list
lives at `/canvas`; each board opens at `/canvas/<id>`.

- Add devices, links and zones, and drag them into place. Layouts are saved per canvas.
- Open a device to see its drawer: checks, ports, cables, SNMP settings, media and its docs page.
- The drawer's Hardware section shows the installed CPU, RAM, storage and network cards, each with a chip for where it came from (Manual, Agent, Proxmox, SNMP). Edit or Add specs opens a form for the CPU, RAM and manual storage and NIC rows; rows reported by an agent, Proxmox or SNMP are listed read-only and never overwritten. Viewers see the section without the edit buttons.
- Export the board as an image in the active theme.
- Zoom changes how much a card shows: icon and status only below 0.6, the usual card up to 1.2, and
  hostname plus service ports above that.
- A banner lists unresolved neighbours: devices seen on a port that Gridhaven cannot match yet.
  See [ports-and-cabling.md](ports-and-cabling.md#unresolved-neighbours).

Data: manual, with status from checks and neighbours from cables, SNMP and plugin ingest.
Route: `/canvas`

### Racks

Shows each rack of a canvas as a front or rear elevation, with used and free units and the
combined power draw against the budget.

- Create a rack with a height of 1 to 60 U.
- Mount a device at a position, move it, or unmount it. Overlaps and devices that run past the top
  are refused.
- Switch the elevation between front and rear.

Data: manual. A device's height comes from its model when you do not set one.
Route: `/racks`, and `/racks/<id>` for one rack.

### Floor plans

Shows an image of a room or building with pins for devices and racks. A pin shows the worst check
state of its device.

- Create a plan and upload a PNG, JPEG or SVG image of up to 10 MB.
- Drag devices and racks from the "Not on this plan" list onto the image.
- Move or remove pins, replace or remove the image.

Data: manual.
Route: `/floor-plans`, and `/floor-plans/<id>` for one plan.

## Monitor

### Services

Lists every check across all canvases with its latest result, uptime over 24 hours, 7 days and
30 days, and a 24-hour history strip. Down checks come first.

- Filter by canvas, state and kind, or search by device name, IP or target.
- Turn "Alert me" on or off for one service or for a selection. See [alerts.md](alerts.md).
- Select rows and switch alerts on by selection, zone or tag.

Data: checks. You add checks from a device on the Canvas.
Route: `/services`

### Health

Lists health items per device: certificates, storage pools, power supplies, sensors, disks and
containers. Each item is `ok`, `warn`, `degraded` or `unknown`. The page opens on the devices that
need a look; if none do, it says so.

- Add, edit or delete a manual item, and override the warn and critical thresholds.
- Filter by canvas and kind.

Data: manual, checks (an HTTPS check records the server certificate) and plugin ingest. A plugin
item that has not been seen for 24 hours reads as `unknown`.
Route: `/health`

### Fleet

One table of every agent: status, last seen, load, CPU, RAM and disk, uptime, containers, pending
updates (with a security count), the soonest certificate expiry, agent version and 24 h CPU and RAM
trends. Counters above the table (Total, Online, Offline, Problems, Need updates) double as filters.

- Filter by zone, tag and status, or switch on "Only problems". Filters and the sort order live in
  the URL, so a reload keeps them.
- Sort on any column; the default puts offline hosts first, then degraded, warn and OK.
- Group by zone or first tag; each group shows how many of its agents are online.
- Click a row, or press Enter on it, to open the agent's node on its canvas. Agents not placed on a
  canvas are not clickable.
- Refreshes every 30 seconds while the tab is visible, or press Refresh.

Data: agent reports (see [agent.md](agent.md)).
Route: `/fleet`

### Alerts

Shows open and resolved alerts, the messages sent for each, notification targets and rules.
Alerts are off for every service until you switch them on.

- Add targets (log, webhook, Discord, Slack, Telegram, ntfy, Gotify or SMTP) and send a test.
- Add rules that widen who alerts: everything, a zone, a tag or one service.
- Use "Enable more" to switch alerts on for a selection, a zone or a tag.
- Flip the master switch and export the setup as YAML.

Data: checks, plus the targets and rules you enter. Full guide: [alerts.md](alerts.md).
Route: `/alerts`

### Logs

Shows log lines newest first, with severity.

- Filter by device and by highest severity, and search the message text.
- Clear one device's lines.

Data: plugin ingest only: the JSON ingest endpoint or raw syslog text posted to the API. Lines
older than `GRIDHAVEN_LOG_RETENTION_DAYS` are removed, and each device keeps at most
`GRIDHAVEN_LOG_MAX_ROWS_PER_NODE` lines. Gridhaven does not listen for syslog itself.
Route: `/logs`

## Inventory

### Models

Shows the device catalog. Each model draws its real front panel from its port groups.

- Search by vendor or name and filter by kind.
- Select a model to see its panel and port groups.
- Below the panel, a Hardware specs card lists the model's catalog specs (form factor, CPU options, RAM, storage, NICs, power, size) with a Verified or Unverified badge and a link to the source. Models without specs show no card.
- Compare models: toggle Compare on up to four rows, then open the tray link to see `/models/compare?slugs=a,b`. Specs sit side by side; rows that differ are tinted and marked, and Only differences hides the rest. The selection lasts for the browser session.
- Clone any model, or create and edit a custom one. Built-in models are read-only.
- Import and download a model as YAML.

Data: built-in YAML files that ship with Gridhaven, plus custom models you enter. A device uses a
model through its model field; ports and rack heights depend on it.

Built-in catalog: the ThinkCentre Tiny family (Lenovo M700 to M920x) and the OptiPlex Micro family
(Dell 3050 to 7020) ship with hardware specs, alongside 20 Netgear switches from the Unmanaged,
Plus and Smart families with their real front panels. Each spec carries a `source`, the vendor spec page
for that model. `verified` is true only once someone has checked the values against that page;
the built-in specs start unverified.
Route: `/models`

### Hardware

Shows installed specs per device: a totals strip for devices, cores, threads, RAM and storage, and a
sortable table with CPU, RAM, storage and NIC counts.

- Sort by name, cores, RAM or storage. Search by name, CPU or model, and filter by tag.
- Export the current view as CSV.
- Select a row to open the device on the Canvas.

Data: the hardware fields on each device, entered by hand or filled in by the node agent. Missing
values show as a dash.
Route: `/hardware`

### Backups

Lists backup jobs per device with the last run, last status and an age check. A job is `ok`,
`warn`, `failed` or `unknown` (never run). The summary row counts problems.

- Add, edit or delete a job and set how old a success may be (`max_age_hours`).
- Show only problems.

Data: manual and plugin ingest. Gridhaven does not run or verify backups.
Route: `/backups`

### Power

Lists UPS devices with state, load, battery and runtime left. A UPS is `on_battery`, `warn`, `ok`
or `unknown`.

- Add, edit or delete a UPS and set the runtime that counts as a warning.

Data: manual and plugin ingest.
Route: `/power`

### Updates

Lists pending package updates per device and a per-device summary. Security updates are marked.

- Add, edit or delete a row, and show only security updates.

Data: manual and plugin ingest. A plugin batch is the full list for that device and source;
packages missing from the next batch are removed.
Route: `/updates`

### Configs

Lists config snapshots per device, newest first, with name, size and SHA-256.

- Add a snapshot by pasting text or uploading a file. An unchanged config is not stored twice.
- Open a snapshot to read it, and compare any two as a unified diff.
- Rename, add notes to or delete a snapshot.

Data: manual and plugin ingest. Snapshots over `GRIDHAVEN_CONFIG_MAX_BYTES` are refused.
Route: `/configs`

### Media

Shows photos and PDF manuals grouped by device.

- Upload a PNG, JPEG, WebP or PDF of up to `GRIDHAVEN_MEDIA_MAX_BYTES`.
- Rename or delete a file. Filter by device and by photo or manual.

Data: manual. The same files show in the Media section of the device drawer on the Canvas.
Route: `/media`

## Network

### IP addresses

Shows VLANs, subnets and DHCP leases. Each subnet reports its size, used and free addresses and
its conflicts.

- Add VLANs and subnets. Subnets cannot overlap within a canvas.
- Open a subnet to see used addresses, the gateway and the DHCP range.
- Import leases from dnsmasq, ISC dhcpd or CSV, with a dry run first.
- Read the conflicts list: duplicate device IPs and lease clashes.

Data: manual (VLANs, subnets, node IPs) and lease imports.
Route: `/ip`, and `/ip/subnets/<id>` for one subnet.

### Domains

Shows domains with days until expiry, and their DNS records.

- Add a domain and its records. Records link to a device by IP or by a device you pick.
- Check the expiring and expired list.

Data: manual. Nothing is looked up live; the records and dates are what you enter.
Route: `/domains`, and `/domains/<id>` for one domain.

### Exposure

Lists what is reachable from outside: tunnels, port forwards and similar. Flags mark entries you
did not mark as intended, entries with no device, admin ports and tunnel hostnames under no known
domain.

- Add, edit or delete an exposure and mark it as intended.
- Import hostnames from a cloudflared `config.yml`, or create entries from HTTP checks that use one
  of your domains. Both start as not intended until you confirm them.

Data: manual, imported ingress files and checks.
Route: `/exposure`

### Discovery

Scans a subnet and lists the hosts it finds in an inbox.

- Start, watch and cancel a scan.
- Accept a host to add it to a canvas as a device, ignore it, or delete it. Bulk actions work on a
  selection.
- Import guests from a Proxmox VE host.

Data: scan. Progress also arrives live over the events stream.
Route: `/discovery`

### Import

Adds devices from a CSV or JSON file.

- Pick a canvas and paste or load the content.
- Preview the result first. Nothing is written until you confirm. The preview goes out of date if
  you change the input.

Data: the file you provide.
Route: `/import`

## Knowledge

### Docs

Shows documentation pages written in Markdown, with `[[wiki links]]` between pages and devices.

- Create, edit and delete pages. Search across all pages.
- Open the revision history of a page and restore an older revision. If someone else saved first,
  you get a conflict instead of an overwrite.
- Each device can have one page, shown in its drawer.

Data: manual.
Route: `/docs`

## System

### Settings

Holds the options for the whole instance.

- Choose the theme.
- Create and revoke API tokens. The secret is shown once.
- Turn the read-only share link on or off. The key is shown once.
- Manage node agents under "Agents": list agents and their per-host `gha_` tokens, add an agent (the token, install one-liner and env file are shown once), rename it, rotate or revoke its token, and create or revoke `ghk_` enrolment keys for fleet installs. Install options and settings are in [agent.md](agent.md).
- Agent nodes appear on the Map with a cloud glyph; their drawer has an "Agent" section with the latest CPU, memory, disk and network values and 24 h trends. Services lists the heartbeat as an AGENT row (run now is disabled) and Health shows a "Remote hosts" section above the device groups.
- Read system information, including the Cloudflare tunnel state. The tunnel token is never shown.

Data: manual, plus runtime information from the server.
Route: `/settings`
