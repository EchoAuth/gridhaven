"""Plan an import against a canvas (dry run) and write the plan in one transaction."""

from dataclasses import dataclass, field
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from gridhaven import events_log
from gridhaven.db import utcnow
from gridhaven.imports.parse import ParsedImport, ParsedRow
from gridhaven.models import Link, LinkKind, Node, NodeType, Zone

GRID_COLS, GRID_DX, GRID_DY, GRID_GAP = 6, 220, 140, 200
FIELDS = ("label", "type", "hostname", "ip", "mac", "notes")
NodeRef = tuple[str, int]  # ("existing", node id) or ("new", index into report rows)


@dataclass
class RowResult:
    row: int
    label: str
    action: str
    node_id: int | None = None
    errors: list[str] = field(default_factory=list)
    changes: dict[str, list[str]] = field(default_factory=dict)


@dataclass
class LinkResult:
    source: str
    target: str
    action: str
    errors: list[str] = field(default_factory=list)


@dataclass
class _Write:
    result: RowResult
    parsed: ParsedRow
    node: Node | None  # existing node for updates, None for creates
    zone: int | str | None  # existing zone id, new zone name, or None
    parent: NodeRef | None


@dataclass
class ImportReport:
    dry_run: bool = True
    committed: bool = False
    rows: list[RowResult] = field(default_factory=list)
    links: list[LinkResult] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    new_zones: list[str] = field(default_factory=list)
    _writes: list[_Write] = field(default_factory=list, repr=False)
    _link_writes: list[tuple[NodeRef, NodeRef, str, str]] = field(default_factory=list, repr=False)
    _format: str = "json"

    @property
    def summary(self) -> dict[str, int]:
        count = {a: sum(r.action == a for r in self.rows) for a in ("create", "update", "skip")}
        return {
            **count,
            "error": sum(r.action == "error" for r in self.rows)
            + sum(link.action == "error" for link in self.links),
            "links": sum(link.action == "create" for link in self.links),
            "zones": len(self.new_zones),
        }

    def to_dict(self) -> dict[str, Any]:
        return {
            "dry_run": self.dry_run,
            "committed": self.committed,
            "summary": self.summary,
            "rows": [vars(r) for r in self.rows],
            "links": [vars(link) for link in self.links],
            "warnings": self.warnings,
        }


def plan_import(
    session: Session,
    canvas_id: int,
    parsed: ParsedImport,
    mode: str = "skip",
    *,
    create_zones: bool = False,
) -> ImportReport:
    """Work out what an import would do. Writes nothing."""
    report = ImportReport(warnings=list(parsed.warnings), _format=parsed.format)
    nodes = list(session.scalars(select(Node).where(Node.canvas_id == canvas_id)))
    zones = {
        z.name.casefold(): z
        for z in session.scalars(select(Zone).where(Zone.canvas_id == canvas_id))
    }
    by_ip = {n.ip: n for n in nodes if n.ip}
    by_host = {n.hostname.casefold(): n for n in nodes if n.hostname}
    by_label = {n.label.casefold(): n for n in nodes}
    zone_names = {z.id: z.name for z in zones.values()}
    node_labels = {n.id: n.label for n in nodes}

    file_labels: dict[str, int] = {}  # casefolded label -> row index in report.rows
    for p in parsed.rows:
        key = p.label.casefold()
        if p.label and key in file_labels:
            first = report.rows[file_labels[key]].row
            p.errors.append(f"label: duplicate of row {first}")
        elif p.label:
            file_labels[key] = len(report.rows)
        report.rows.append(RowResult(row=p.row, label=p.label, action="error", errors=p.errors))

    refs: dict[str, NodeRef] = {}  # casefolded label -> node reference
    pending: list[tuple[int, ParsedRow, Node | None]] = []
    for i, p in enumerate(parsed.rows):
        match = None
        if not p.errors:
            match = (
                (by_ip.get(p.ip) if p.ip else None)
                or (by_host.get(p.hostname.casefold()) if p.hostname else None)
                or by_label.get(p.label.casefold())
            )
        if p.label and file_labels.get(p.label.casefold()) == i:
            refs[p.label.casefold()] = ("existing", match.id) if match else ("new", i)
        pending.append((i, p, match))

    def resolve(label: str) -> NodeRef | None:
        key = label.casefold()
        if key in refs:
            return refs[key]
        if key in by_label:
            return ("existing", by_label[key].id)
        return None

    new_zone_names: dict[str, str] = {}
    for i, p, match in pending:
        res = report.rows[i]
        if res.action == "error" and p.errors:
            continue
        zone: int | str | None = None
        if p.zone:
            z = zones.get(p.zone.casefold())
            if z is not None:
                zone = z.id
            elif create_zones:
                zone = new_zone_names.setdefault(p.zone.casefold(), p.zone)
            else:
                p.errors.append(f"zone: '{p.zone}' not found on this canvas")
        parent: NodeRef | None = None
        if p.parent:
            parent = resolve(p.parent)
            if parent is None:
                p.errors.append(f"parent: '{p.parent}' not found")
            elif parent == refs.get(p.label.casefold()):
                p.errors.append("parent: a node cannot be its own parent")
                parent = None
        if p.errors:
            continue
        if match is None:
            res.action = "create"
            report._writes.append(_Write(res, p, None, zone, parent))
            continue
        res.node_id = match.id
        if mode != "update":
            res.action = "skip"
            continue
        for f in FIELDS:
            new, old = getattr(p, f), str(getattr(match, f) or "")
            if f == "type":
                old = match.type.value
            if new and new != old:
                res.changes[f] = [old, new]
        if isinstance(zone, int) and zone != match.zone_id:
            res.changes["zone"] = [zone_names.get(match.zone_id, ""), zone_names[zone]]
        elif isinstance(zone, str):
            res.changes["zone"] = [zone_names.get(match.zone_id, ""), zone]
        if parent is not None and parent != ("existing", match.parent_id):
            old_parent = node_labels.get(match.parent_id, "") if match.parent_id else ""
            res.changes["parent"] = [old_parent, p.parent]
        res.action = "update" if res.changes else "skip"
        if res.changes:
            report._writes.append(_Write(res, p, match, zone, parent))

    for r, (_, p, _m) in zip(report.rows, pending, strict=True):
        r.errors = p.errors
        if p.errors:
            r.action = "error"
    # Zones are only created for rows that will really be written.
    written = {w.zone.casefold() for w in report._writes if isinstance(w.zone, str)}
    report.new_zones = [n for k, n in new_zone_names.items() if k in written]

    _plan_links(session, canvas_id, parsed, report, resolve)
    return report


def _plan_links(
    session: Session, canvas_id: int, parsed: ParsedImport, report: ImportReport, resolve
) -> None:  # type: ignore[no-untyped-def]
    existing = {
        frozenset((link.source_id, link.target_id))
        for link in session.scalars(select(Link).where(Link.canvas_id == canvas_id))
    }
    seen: set[frozenset[NodeRef]] = set()
    for pl in parsed.links:
        res = LinkResult(pl.source, pl.target, "error", list(pl.errors))
        report.links.append(res)
        if res.errors:
            continue
        src, dst = resolve(pl.source), resolve(pl.target)
        if src is None:
            res.errors.append(f"source: '{pl.source}' not found")
        if dst is None:
            res.errors.append(f"target: '{pl.target}' not found")
        if res.errors:
            continue
        assert src is not None and dst is not None
        if src == dst:
            res.errors.append("source and target are the same node")
            continue
        pair = frozenset((src, dst))
        dup = pair in seen or (
            src[0] == dst[0] == "existing" and frozenset((src[1], dst[1])) in existing
        )
        if dup:
            res.action = "skip"
            continue
        seen.add(pair)
        res.action = "create"
        report._link_writes.append((src, dst, pl.kind or LinkKind.ethernet.value, pl.label))


def apply_import(
    session: Session,
    canvas_id: int,
    parsed: ParsedImport,
    mode: str = "skip",
    *,
    create_zones: bool = False,
) -> ImportReport:
    """Plan the import and write it in one transaction; nothing is written if any row errors."""
    report = plan_import(session, canvas_id, parsed, mode, create_zones=create_zones)
    report.dry_run = False
    if report.summary["error"] > 0:
        return report
    stamp = {"format": parsed.format, "at": utcnow().isoformat()}
    try:
        zone_ids = _write(session, canvas_id, report, stamp)
        session.commit()
        if report.rows:
            events_log.notify(canvas_id)
        del zone_ids
    except Exception:
        session.rollback()
        raise
    report.committed = True
    return report


def _write(
    session: Session, canvas_id: int, report: ImportReport, stamp: dict[str, str]
) -> dict[str, int]:
    nodes = list(session.scalars(select(Node).where(Node.canvas_id == canvas_id)))
    zones = list(session.scalars(select(Zone).where(Zone.canvas_id == canvas_id)))
    base = max((n.y for n in nodes), default=0.0) + GRID_GAP
    zone_ids = {z.name.casefold(): z.id for z in zones}
    zone_base = max((z.y + z.height for z in zones), default=0.0)
    for i, name in enumerate(report.new_zones):
        zone = Zone(canvas_id=canvas_id, name=name[:80], x=float(i * 340), y=zone_base + 40)
        session.add(zone)
        session.flush()
        zone_ids[name.casefold()] = zone.id

    made: dict[int, Node] = {}  # report row index -> new node
    index = {id(r): i for i, r in enumerate(report.rows)}
    n_new = 0
    for w in report._writes:
        p = w.parsed
        zone_id = zone_ids[w.zone.casefold()] if isinstance(w.zone, str) else w.zone
        if w.node is None:
            node = Node(
                canvas_id=canvas_id,
                type=NodeType(p.type or NodeType.server.value),
                label=p.label,
                hostname=p.hostname,
                ip=p.ip,
                mac=p.mac,
                notes=p.notes,
                zone_id=zone_id,
                x=float((n_new % GRID_COLS) * GRID_DX),
                y=base + (n_new // GRID_COLS) * GRID_DY,
                meta_json={"import": stamp},
            )
            n_new += 1
            session.add(node)
            made[index[id(w.result)]] = node
        else:
            node = w.node
            old_ip = node.ip
            for f in FIELDS:
                if value := getattr(p, f):
                    setattr(node, f, NodeType(value) if f == "type" else value)
            if zone_id is not None:
                node.zone_id = zone_id
            if node.ip != old_ip:
                events_log.record(
                    session, node, "ip_changed", events_log.ip_change_detail(old_ip, node.ip)
                )
    session.flush()
    for w in report._writes:
        node = w.node or made[index[id(w.result)]]
        w.result.node_id = node.id
        if w.node is None:
            events_log.record(session, node, "created", "via import")
        if w.parent is not None:
            node.parent_id = _node_id(w.parent, made)
    for src, dst, kind, label in report._link_writes:
        session.add(
            Link(
                canvas_id=canvas_id,
                source_id=_node_id(src, made),
                target_id=_node_id(dst, made),
                kind=LinkKind(kind),
                label=label,
            )
        )
    session.flush()
    return zone_ids


def _node_id(ref: NodeRef, made: dict[int, Node]) -> int:
    return ref[1] if ref[0] == "existing" else made[ref[1]].id
