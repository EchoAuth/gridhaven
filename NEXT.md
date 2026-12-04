# 35d2 Installed specs editor and model spec card

## Goal
Show and edit a device's installed hardware in the device drawer, and show a model's catalog `specs`
on `/models/:slug`. Frontend only: `GET/PUT /api/nodes/{id}/specs` and `ModelSpecs` already exist
(`getNodeSpecs`, `putNodeSpecs` in `frontend/src/api/client.ts`; types in `frontend/src/api/types.ts`).

## Files
- New `frontend/src/hardware/HardwareSection.tsx` (+ `.test.tsx`): drawer section.
- New `frontend/src/hardware/SpecsForm.tsx` (+ `.test.tsx`): edit form, pure `validateSpecs()` export.
- New `frontend/src/hardware/SpecSourceChip.tsx`: chip for `SpecSource` (Manual/Agent/Proxmox/SNMP),
  same look as `ports/SourceChip.tsx` (text always shown, border style as non-colour cue). Reuse its CSS
  classes or add `ports__src--agent|proxmox` variants; do not invent a second chip style.
- New `frontend/src/hardware/ModelSpecCard.tsx` (+ `.test.tsx`) and `frontend/src/hardware/hardware.css`.
- Change `frontend/src/canvas/DeviceDrawer.tsx`: render `<HardwareSection key={`hw-${node.id}`}
  nodeId={node.id} readOnly={readOnly} />` after the Details section, before Connections.
- Change `frontend/src/pages/Models.tsx` `ModelDetail`: render `<ModelSpecCard specs={model.specs} />`
  below `<FrontPanel>`.
- Update `docs/pages.md` (Map drawer + Models sections, two or three sentences each).

## API (existing)
`GET /api/nodes/{id}/specs` -> `NodeSpecs` { cpu_model, cpu_cores, cpu_threads, ram_installed_gb,
ram_slots_total, ram_slots_free, sources: {field: source}, storage[{id,device,kind,size_gb,health,source}],
nics[{id,name,mac,speed_mbps,source}], updated_at }.
`PUT` body `NodeSpecsUpdate`: present fields set, `null` clears, absent untouched. `storage`/`nics`
lists replace ONLY rows with source `manual`; non-manual rows are never sent/edited. 422 on
inconsistent values (threads < cores, free slots > total) with `detail` string.

## HardwareSection behaviour
- Heading "Hardware" (`aria-labelledby`), uses `drawer__section`.
- Loading: one-line skeleton/"Loading hardware". Error: message + Retry button.
- Empty (all scalars null, no storage, no nics): "No hardware recorded" + "Add specs" button (hidden
  when readOnly).
- Filled: definition grid: CPU (model), Cores / threads ("6 / 12"), RAM ("32 GB, 1 of 2 slots free"),
  each with its SpecSourceChip from `sources`. Lists: Storage (device, kind label, size "512 GB" /
  "2 TB" at >= 1000, health with text not colour only) and NICs (name, mono MAC, speed "2.5 Gbps"),
  each row with its source chip. Empty fields hidden. Numbers use tabular numerals.
- "Edit" button (hidden when readOnly) swaps in SpecsForm; Cancel restores view without request.

## SpecsForm
- Inputs: CPU model text; cores, threads, RAM GB, slots total, slots free as number inputs (blank =
  null); repeatable manual storage rows (device, kind select, size GB, health select) and manual NIC
  rows (name, MAC, speed Mbps) with Add/Remove buttons, each control labelled.
- Non-manual storage/NIC rows listed read-only with chip and note "from <source>, not editable".
- `validateSpecs()` client-side: non-negative integers, threads >= cores, free <= total, storage
  device + size > 0 required, MAC format `xx:xx:xx:xx:xx:xx` if given. Errors inline per field.
- Save sends only changed scalars plus full manual `storage`/`nics` lists; shows server 422 `detail`;
  on success returns to view with the response data. Save disabled while saving.

## ModelSpecCard
- `specs` null/undefined or empty object: render nothing.
- Card "Hardware specs" with rows: form factor, year, CPU options (list: name, cores/threads, GHz,
  TDP), RAM (type, slots, max GB, MT/s), storage (M.2 NVMe/SATA, 2.5"/3.5" bays, PCIe), NICs
  ("2 x 2.5 Gbps (i226-V)"), video, USB, power ("65 W adapter", PoE budget), vPro/AMT, dimensions
  "W x D x H mm", weight. Any missing field or row is hidden.
- Footer: "Verified" or "Unverified" badge (text, not colour only) and source as an external link
  (`target=_blank rel="noopener noreferrer"`) when set.

## Taste rules (app-relevant subset of taste-skill)
One system: existing card, button and chip styles and radius scale only; theme CSS variables only,
no hard-coded colours (works in all 7 themes); every control named and keyboard reachable with
visible focus; usable at 390 px with no horizontal page scroll; no caption explaining the UI.

## Acceptance
1. Vitest: HardwareSection shows loading, error+retry, empty, filled (chips per field, storage/NIC
   rows), and hides Add/Edit when readOnly.
2. Vitest: SpecsForm save posts only manual rows and changed scalars (mock `putNodeSpecs`), shows
   422 detail, and `validateSpecs` rejects threads < cores, free > total, bad MAC.
3. Vitest: ModelSpecCard renders nothing for null specs, hides missing fields, shows verified/source.
4. Models.test updated: detail page for a model with specs shows "Hardware specs".
5. `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` pass in `frontend/`; backend
   `ruff` and `pytest` unchanged and green.
