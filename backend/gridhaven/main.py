import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import APIRouter, Depends, FastAPI, HTTPException, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse

from gridhaven.api import (
    agent,
    agent_files,
    agent_release,
    agent_tokens,
    agents,
    alert_rules,
    alerts,
    auth,
    bonds,
    cables,
    canvases,
    checks,
    configlogs,
    discovery,
    domains,
    enrolment_keys,
    events,
    fleet,
    floor_plans,
    health,
    health_items,
    imports,
    ipam,
    links,
    media,
    meta,
    models_catalog,
    nodes,
    ops,
    pages,
    ports,
    racks,
    services,
    settings_ui,
    share,
    snmp,
    specs,
    system,
    tokens,
    zones,
)
from gridhaven.api.deps import read_scope
from gridhaven.checks.scheduler import scheduler_loop
from gridhaven.config import get_settings
from gridhaven.db import SessionLocal, get_engine
from gridhaven.metric_buffer import flush_loop, flush_now
from gridhaven.migrate import upgrade_to_head
from gridhaven.security_headers import SecurityHeadersMiddleware
from gridhaven.seed import seed_demo

DEFAULT_STATIC_DIR = Path(__file__).resolve().parents[2] / "frontend" / "dist"

OPENAPI_TAGS = [
    {"name": "canvases", "description": "Canvases, their detail view and saved layout."},
    {"name": "zones", "description": "Zones and VLAN regions drawn on a canvas."},
    {"name": "nodes", "description": "Devices, guests and services placed on a canvas."},
    {"name": "links", "description": "Connections between two nodes of a canvas."},
    {"name": "checks", "description": "Status checks, run-now and result history."},
    {"name": "services", "description": "Every check across all canvases with uptime and history."},
    {"name": "alerts", "description": "Per-service alerts, notification targets and the outbox."},
    {"name": "discovery", "description": "Network scans and the review queue of found hosts."},
    {"name": "imports", "description": "Bulk import of devices and links from JSON or CSV."},
    {"name": "models", "description": "Device model catalog: built-in and custom front panels."},
    {"name": "ports", "description": "Per-port state and cabling merged from several sources."},
    {
        "name": "floor-plans",
        "description": "Floor plan images and pins placing devices and racks on them.",
    },
    {
        "name": "hardware",
        "description": "Installed CPU, RAM, storage and NICs per device, with fleet totals.",
    },
    {"name": "media", "description": "Photos and PDF manuals stored per device."},
    {"name": "racks", "description": "Racks, mounted devices, free units and power budget."},
    {
        "name": "ip",
        "description": "VLANs, subnets, DHCP leases, used and free addresses, conflicts.",
    },
    {"name": "snmp", "description": "Read-only SNMP polling settings per device."},
    {"name": "pages", "description": "Documentation pages, revisions, wiki links and search."},
    {"name": "events", "description": "Live check state changes over Server-Sent Events."},
    {"name": "auth", "description": "Admin setup, login, logout and password change."},
    {"name": "tokens", "description": "Bearer API tokens for scripts and automation."},
    {"name": "agents", "description": "Remote node agents: tokens, enrollment and metric reports."},
    {"name": "share", "description": "Read-only share link for viewing without an account."},
    {"name": "settings", "description": "Interface preferences such as the theme."},
    {"name": "system", "description": "Health and build metadata."},
]


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    upgrade_to_head(settings.db_url)
    if settings.seed_demo:
        with SessionLocal(bind=get_engine(settings.db_url)) as session:
            seed_demo(session)
    task = asyncio.create_task(scheduler_loop(settings)) if settings.checks_enabled else None
    flusher = (
        asyncio.create_task(flush_loop(settings)) if settings.agent_metric_flush_ms > 0 else None
    )
    try:
        yield
    finally:
        running = [t for t in (task, flusher) if t is not None]
        for t in running:
            t.cancel()
        await asyncio.gather(*running, return_exceptions=True)
        try:
            flush_now(settings)
        except Exception:
            logging.getLogger(__name__).exception("final agent metric flush failed")


SECRET_FIELDS = {"community", "v3_auth_key", "v3_priv_key", "secret"}


async def validation_handler(_request: Request, exc: RequestValidationError) -> JSONResponse:
    errors = []
    for err in exc.errors():
        if SECRET_FIELDS & {str(part) for part in err.get("loc", ())}:
            err = {k: v for k, v in err.items() if k not in ("input", "ctx")}
            err["msg"] = "Invalid value"
        errors.append(err)
    return JSONResponse(status_code=422, content={"detail": jsonable_encoder(errors)})


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        lifespan=lifespan,
        title=settings.app_name,
        docs_url="/api/docs",
        openapi_url="/api/openapi.json",
        redoc_url=None,
        openapi_tags=OPENAPI_TAGS,
    )

    app.add_exception_handler(RequestValidationError, validation_handler)  # type: ignore[arg-type]
    app.add_middleware(SecurityHeadersMiddleware)

    api = APIRouter(prefix="/api")
    api.include_router(health.router, tags=["system"])
    api.include_router(meta.router, tags=["system"])
    api.include_router(auth.router)
    api.include_router(agent.router)
    protected = APIRouter(dependencies=[Depends(read_scope)])
    protected.include_router(canvases.router)
    protected.include_router(zones.router)
    protected.include_router(nodes.router)
    protected.include_router(links.router)
    protected.include_router(models_catalog.router)
    protected.include_router(checks.router)
    protected.include_router(services.router)
    protected.include_router(alert_rules.router)
    protected.include_router(alerts.router)
    protected.include_router(health_items.router)
    protected.include_router(discovery.router)
    protected.include_router(imports.router)
    protected.include_router(pages.router)
    protected.include_router(ports.router)
    protected.include_router(cables.router)
    protected.include_router(bonds.router)
    protected.include_router(racks.router)
    protected.include_router(floor_plans.router)
    protected.include_router(ipam.router)
    protected.include_router(domains.router)
    protected.include_router(ops.router)
    protected.include_router(configlogs.router)
    protected.include_router(media.router)
    protected.include_router(snmp.router)
    protected.include_router(events.router)
    protected.include_router(tokens.router)
    protected.include_router(agent_tokens.router)
    protected.include_router(agent_release.router)
    protected.include_router(agents.router)
    protected.include_router(agents.nodes_router)
    protected.include_router(fleet.router)
    protected.include_router(specs.node_router)
    protected.include_router(specs.router)
    protected.include_router(specs.csv_router)
    protected.include_router(enrolment_keys.router)
    protected.include_router(share.router)
    protected.include_router(settings_ui.router)
    protected.include_router(system.router)
    api.include_router(protected)
    app.include_router(api)
    app.include_router(agent_files.router)

    static_dir = settings.static_dir or DEFAULT_STATIC_DIR
    index = static_dir / "index.html"
    if index.is_file():
        root = static_dir.resolve()

        @app.get("/{path:path}", include_in_schema=False)
        def spa(path: str) -> FileResponse:
            if path in ("api", "agent") or path.startswith(("api/", "agent/")):
                raise HTTPException(status_code=404, detail="Not Found")
            candidate = (root / path).resolve()
            if path and candidate.is_file() and candidate.is_relative_to(root):
                return FileResponse(candidate)
            return FileResponse(index)

    return app
