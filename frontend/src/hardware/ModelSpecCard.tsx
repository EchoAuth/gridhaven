import type { CpuOption, FormFactor, ModelSpecs } from "../api/types";
import "../ports/ports.css";
import { gbpsText } from "./format";
import "./hardware.css";

const FORM_LABEL: Record<FormFactor, string> = {
  tiny: "Tiny",
  micro: "Micro",
  mini: "Mini",
  sff: "Small form factor",
  desktop: "Desktop",
  tower: "Tower",
  "1u": "1U rack",
  "2u": "2U rack",
  "4u": "4U rack",
  desktop_switch: "Desktop switch",
  rack_switch: "Rack switch",
};

const n = (v: number | null | undefined): v is number => typeof v === "number";

function cpuText(c: CpuOption): string {
  const parts = [c.name];
  if (n(c.cores)) parts.push(n(c.threads) ? `${c.cores}C/${c.threads}T` : `${c.cores}C`);
  if (n(c.base_ghz)) parts.push(n(c.boost_ghz) ? `${c.base_ghz} to ${c.boost_ghz} GHz` : `${c.base_ghz} GHz`);
  if (n(c.tdp_w)) parts.push(`${c.tdp_w} W TDP`);
  return parts.join(", ");
}

function rows(s: ModelSpecs): [string, React.ReactNode][] {
  const out: [string, React.ReactNode][] = [];
  if (s.form_factor) out.push(["Form factor", FORM_LABEL[s.form_factor] ?? s.form_factor]);
  if (n(s.release_year)) out.push(["Year", String(s.release_year)]);
  if (s.cpu_options && s.cpu_options.length > 0)
    out.push([
      "CPU options",
      <ul className="mspec__cpus" key="cpu">
        {s.cpu_options.map((c, i) => (
          <li key={`${c.name}-${i}`}>{cpuText(c)}</li>
        ))}
      </ul>,
    ]);
  if (s.ram) {
    const p: string[] = [];
    if (s.ram.type) p.push(s.ram.type);
    if (n(s.ram.slots)) p.push(`${s.ram.slots} ${s.ram.slots === 1 ? "slot" : "slots"}`);
    if (n(s.ram.max_gb)) p.push(`up to ${s.ram.max_gb} GB`);
    if (n(s.ram.speed_mts)) p.push(`${s.ram.speed_mts} MT/s`);
    if (p.length) out.push(["RAM", p.join(", ")]);
  }
  if (s.storage) {
    const p: string[] = [];
    if (n(s.storage.m2_nvme)) p.push(`${s.storage.m2_nvme} x M.2 NVMe`);
    if (n(s.storage.m2_sata)) p.push(`${s.storage.m2_sata} x M.2 SATA`);
    if (n(s.storage.bays_25)) p.push(`${s.storage.bays_25} x 2.5" bay`);
    if (n(s.storage.bays_35)) p.push(`${s.storage.bays_35} x 3.5" bay`);
    if (s.storage.pcie) p.push(`PCIe ${s.storage.pcie}`);
    if (p.length) out.push(["Storage", p.join(", ")]);
  }
  if (s.nics && s.nics.length > 0)
    out.push([
      "NICs",
      s.nics.map((x) => `${x.count} x ${gbpsText(x.speed_mbps)}${x.chipset ? ` (${x.chipset})` : ""}`).join(", "),
    ]);
  if (s.video) out.push(["Video", s.video]);
  if (s.usb) out.push(["USB", s.usb]);
  const power: string[] = [];
  if (n(s.power_w)) power.push(`${s.power_w} W${s.power_type ? ` ${s.power_type}` : ""}`);
  else if (s.power_type) power.push(s.power_type);
  if (n(s.poe_budget_w)) power.push(`${s.poe_budget_w} W PoE budget`);
  if (power.length) out.push(["Power", power.join(", ")]);
  if (typeof s.vpro_amt === "boolean") out.push(["vPro / AMT", s.vpro_amt ? "Yes" : "No"]);
  const d = s.dimensions_mm;
  if (d && (n(d.w) || n(d.d) || n(d.h)))
    out.push(["Dimensions", `${d.w ?? "?"} x ${d.d ?? "?"} x ${d.h ?? "?"} mm`]);
  if (n(s.weight_kg)) out.push(["Weight", `${s.weight_kg} kg`]);
  return out;
}

const safeUrl = (u: string): boolean => /^https?:\/\//i.test(u);

/** A model's catalog specs. Renders nothing when there are none. */
export default function ModelSpecCard({ specs }: { specs: ModelSpecs | null | undefined }) {
  if (!specs) return null;
  const list = rows(specs);
  const verified = specs.verified === true;
  const source = specs.source?.trim() ?? "";
  if (list.length === 0 && !source && specs.verified === undefined) return null;
  return (
    <section className="mspec" aria-labelledby="mspec-title">
      <h3 className="mspec__title" id="mspec-title">
        Hardware specs
      </h3>
      {list.length > 0 && (
        <dl className="mspec__rows">
          {list.map(([k, v]) => (
            <div key={k} className="mspec__row">
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      <p className="mspec__foot">
        <span className={`ports__src ${verified ? "ports__src--cable" : "ports__src--cdp"}`}>{verified ? "Verified" : "Unverified"}</span>
        {source &&
          (safeUrl(source) ? (
            <a href={source} target="_blank" rel="noopener noreferrer">
              Source
            </a>
          ) : (
            <span>Source: {source}</span>
          ))}
      </p>
    </section>
  );
}
