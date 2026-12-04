from typing import Annotated

import yaml
from fastapi import APIRouter, HTTPException, Query, Response
from pydantic import BaseModel, ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from gridhaven.api.deps import SessionDep, UserDep
from gridhaven.catalog.loader import derive_summary, expand_ports, load_builtin, port_count
from gridhaven.catalog.schema import (
    CloneBody,
    DeviceModelRead,
    DeviceModelSummary,
    FormFactor,
    ModelDefinition,
)
from gridhaven.models import DeviceModel, Node

router = APIRouter(prefix="/models", tags=["models"])

MAX_YAML_BYTES = 64 * 1024


class ImportBody(BaseModel):
    yaml: str
    overwrite: bool = False


def _readable(exc: ValidationError) -> str:
    parts = []
    for err in exc.errors():
        where = ".".join(str(p) for p in err["loc"])
        msg = str(err["msg"]).removeprefix("Value error, ")
        parts.append(f"{where}: {msg}" if where else msg)
    return "; ".join(parts)


def _summary(model: ModelDefinition, builtin: bool) -> DeviceModelSummary:
    return DeviceModelSummary(
        slug=model.slug,
        vendor=model.vendor,
        name=model.name,
        kind=model.kind,
        height_u=model.height_u,
        port_count=port_count(model),
        builtin=builtin,
        **derive_summary(model.specs),
    )


def _read(model: ModelDefinition, builtin: bool) -> DeviceModelRead:
    return DeviceModelRead(
        **_summary(model, builtin).model_dump(),
        groups=model.groups,
        specs=model.specs,
        ports=expand_ports(model),
    )


def _from_row(row: DeviceModel) -> ModelDefinition:
    return ModelDefinition.model_validate(
        {
            "slug": row.slug,
            "vendor": row.vendor,
            "name": row.name,
            "kind": row.kind,
            "height_u": row.height_u,
            "groups": row.layout_json.get("groups", []),
            "specs": row.specs_json,
        }
    )


def _find(session: Session, slug: str) -> tuple[ModelDefinition, bool, DeviceModel | None]:
    built = load_builtin().get(slug)
    if built is not None:
        return built, True, None
    row = session.scalar(select(DeviceModel).where(DeviceModel.slug == slug))
    if row is None:
        raise HTTPException(status_code=404, detail=f"Device model {slug!r} not found")
    return _from_row(row), False, row


def _slug_taken(session: Session, slug: str) -> bool:
    return slug in load_builtin() or (
        session.scalar(select(DeviceModel.id).where(DeviceModel.slug == slug)) is not None
    )


def _store(model: ModelDefinition) -> dict:
    return {"groups": [g.model_dump() for g in model.groups]}


def _specs(model: ModelDefinition) -> dict | None:
    return model.specs.model_dump(mode="json") if model.specs else None


def _create(session: Session, model: ModelDefinition) -> DeviceModelRead:
    if _slug_taken(session, model.slug):
        raise HTTPException(status_code=409, detail=f"Slug {model.slug!r} is already taken")
    session.add(
        DeviceModel(
            slug=model.slug,
            vendor=model.vendor,
            name=model.name,
            kind=model.kind,
            height_u=model.height_u,
            layout_json=_store(model),
            specs_json=_specs(model),
        )
    )
    session.commit()
    return _read(model, False)


def _all_summaries(session: Session) -> list[DeviceModelSummary]:
    items = [_summary(m, True) for m in load_builtin().values()]
    items += [_summary(_from_row(r), False) for r in session.scalars(select(DeviceModel))]
    return items


@router.get("/facets")
def model_facets(session: SessionDep) -> dict[str, list[str]]:
    items = _all_summaries(session)
    return {
        "vendors": sorted({i.vendor for i in items}, key=str.lower),
        "families": sorted({i.family for i in items if i.family}, key=str.lower),
        "form_factors": sorted({i.form_factor for i in items if i.form_factor}),
    }


@router.get("", response_model=list[DeviceModelSummary])
def list_models(
    session: SessionDep,
    kind: str | None = None,
    q: Annotated[str | None, Query(max_length=120)] = None,
    vendor: str | None = None,
    family: str | None = None,
    form_factor: FormFactor | None = None,
    ram_min_gb: int | None = None,
    bay_25: bool | None = None,
    nic_min_mbps: int | None = None,
) -> list[DeviceModelSummary]:
    items = _all_summaries(session)
    if vendor:
        items = [i for i in items if i.vendor.lower() == vendor.strip().lower()]
    if family:
        items = [i for i in items if (i.family or "").lower() == family.strip().lower()]
    if form_factor is not None:
        items = [i for i in items if i.form_factor == form_factor]
    if ram_min_gb is not None:
        items = [i for i in items if i.ram_max_gb is not None and i.ram_max_gb >= ram_min_gb]
    if bay_25:
        items = [i for i in items if i.has_25_bay]
    if nic_min_mbps is not None:
        items = [i for i in items if i.max_nic_mbps is not None and i.max_nic_mbps >= nic_min_mbps]
    if kind:
        items = [i for i in items if i.kind == kind]
    if q:
        needle = q.strip().lower()
        items = [i for i in items if needle in f"{i.vendor} {i.name} {i.slug}".lower()]
    items.sort(key=lambda i: (i.vendor.lower(), i.name.lower(), i.slug))
    return items


@router.post("", response_model=DeviceModelRead, status_code=201)
def create_model(body: ModelDefinition, session: SessionDep, _user: UserDep) -> DeviceModelRead:
    return _create(session, body)


@router.post("/import", response_model=DeviceModelRead, status_code=201)
def import_model(
    body: ImportBody, response: Response, session: SessionDep, _user: UserDep
) -> DeviceModelRead:
    if len(body.yaml.encode()) > MAX_YAML_BYTES:
        raise HTTPException(status_code=413, detail="YAML is larger than 64 KiB")
    try:
        data = yaml.safe_load(body.yaml)
    except yaml.YAMLError as exc:
        raise HTTPException(status_code=422, detail=f"Invalid YAML: {exc}") from exc
    if not isinstance(data, dict):
        raise HTTPException(status_code=422, detail="YAML must be a mapping of model fields")
    try:
        model = ModelDefinition.model_validate(data)
    except ValidationError as exc:
        raise HTTPException(status_code=422, detail=_readable(exc)) from exc
    if model.slug in load_builtin():
        raise HTTPException(status_code=403, detail="Built-in models are read-only")
    row = session.scalar(select(DeviceModel).where(DeviceModel.slug == model.slug))
    if row is None:
        return _create(session, model)
    if not body.overwrite:
        raise HTTPException(status_code=409, detail=f"Slug {model.slug!r} is already taken")
    row.vendor, row.name, row.kind = model.vendor, model.name, model.kind
    row.height_u = model.height_u
    row.layout_json = _store(model)
    row.specs_json = _specs(model)
    session.commit()
    response.status_code = 200
    return _read(model, False)


@router.get("/{slug}/yaml")
def export_yaml(slug: str, session: SessionDep) -> Response:
    model, _, _ = _find(session, slug)
    text = yaml.safe_dump(model.model_dump(mode="json", exclude_none=True), sort_keys=False)
    return Response(
        content=text,
        media_type="text/yaml; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{model.slug}.yaml"'},
    )


@router.get("/{slug}", response_model=DeviceModelRead)
def get_model(slug: str, session: SessionDep) -> DeviceModelRead:
    model, builtin, _ = _find(session, slug)
    return _read(model, builtin)


@router.put("/{slug}", response_model=DeviceModelRead)
def update_model(
    slug: str, body: ModelDefinition, session: SessionDep, _user: UserDep
) -> DeviceModelRead:
    _, builtin, row = _find(session, slug)
    if builtin or row is None:
        raise HTTPException(status_code=403, detail="Built-in models are read-only")
    if body.slug != slug:
        raise HTTPException(status_code=422, detail="slug in the body must equal the path")
    row.vendor, row.name, row.kind = body.vendor, body.name, body.kind
    row.height_u = body.height_u
    row.layout_json = _store(body)
    row.specs_json = _specs(body)
    session.commit()
    return _read(body, False)


@router.delete("/{slug}", status_code=204)
def delete_model(slug: str, session: SessionDep, _user: UserDep) -> Response:
    _, builtin, row = _find(session, slug)
    if builtin or row is None:
        raise HTTPException(status_code=403, detail="Built-in models are read-only")
    used = session.scalar(select(func.count()).select_from(Node).where(Node.model_slug == slug))
    if used:
        raise HTTPException(status_code=409, detail=f"{used} node(s) use this model")
    session.delete(row)
    session.commit()
    return Response(status_code=204)


@router.post("/{slug}/clone", response_model=DeviceModelRead, status_code=201)
def clone_model(slug: str, body: CloneBody, session: SessionDep, _user: UserDep) -> DeviceModelRead:
    source, _, _ = _find(session, slug)
    try:
        clone = ModelDefinition.model_validate(
            source.model_copy(update={"slug": body.slug, "name": body.name}).model_dump()
        )
    except ValidationError as exc:  # pragma: no cover - source is already valid
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return _create(session, clone)
