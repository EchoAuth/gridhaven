from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse

from gridhaven.api.deps import SessionDep, get_or_404, unprocessable
from gridhaven.imports.apply import apply_import, plan_import
from gridhaven.imports.parse import ImportTooLargeError, ParseError, parse_csv, parse_json
from gridhaven.models import Canvas
from gridhaven.schemas.imports import ImportReportOut, ImportRequest

router = APIRouter(prefix="/imports", tags=["imports"])


@router.post("", response_model=ImportReportOut, responses={422: {"model": ImportReportOut}})
def run_import(body: ImportRequest, session: SessionDep) -> ImportReportOut | JSONResponse:
    get_or_404(session, Canvas, body.canvas_id)
    try:
        parsed = (parse_csv if body.format == "csv" else parse_json)(body.content)
    except ImportTooLargeError as exc:
        raise HTTPException(status_code=413, detail=str(exc)) from exc
    except ParseError as exc:
        raise unprocessable(str(exc)) from exc
    run = plan_import if body.dry_run else apply_import
    report = run(session, body.canvas_id, parsed, body.mode, create_zones=body.create_zones)
    report.dry_run = body.dry_run
    out = ImportReportOut.model_validate(report.to_dict())
    if not body.dry_run and report.summary["error"] > 0:
        return JSONResponse(status_code=422, content=out.model_dump())
    return out
