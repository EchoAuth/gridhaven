"""Background scan jobs: run a scan, park the hosts in the review queue."""

import asyncio
import logging
import shutil

from sqlalchemy import select
from sqlalchemy.orm import Session

from gridhaven.checks import events
from gridhaven.config import Settings
from gridhaven.db import SessionLocal, get_engine, utcnow
from gridhaven.discovery import scanner
from gridhaven.models import DiscoveredHost, ScanJob

log = logging.getLogger(__name__)

_tasks: dict[int, asyncio.Task[None]] = {}


def pick_method(settings: Settings) -> str:
    return "nmap" if settings.scan_prefer_nmap and shutil.which("nmap") else "python"


def store_hits(session: Session, job: ScanJob, hits: list[scanner.HostHit]) -> None:
    for hit in hits:
        row = session.scalar(
            select(DiscoveredHost).where(
                DiscoveredHost.source == "scan",
                DiscoveredHost.ip == hit.ip,
                DiscoveredHost.status == "pending",
            )
        )
        if row is None:
            row = DiscoveredHost(source="scan", ip=hit.ip, status="pending")
            session.add(row)
        row.job_id = job.id
        row.hostname = hit.hostname
        row.mac = hit.mac
        row.vendor = hit.vendor
        row.open_ports = hit.open_ports
        row.suggested_type = scanner.suggest_type(hit)


def _publish_progress(job_id: int, progress: float, found: int) -> None:
    events.publish(
        {
            "type": "scan.progress",
            "job_id": job_id,
            "progress": round(progress, 3),
            "hosts_found": found,
        }
    )


async def run_job(settings: Settings, job_id: int) -> None:
    engine = get_engine(settings.db_url)
    status = "failed"
    try:
        with SessionLocal(bind=engine) as session:
            job = session.get(ScanJob, job_id)
            if job is None or job.status != "queued":
                return
            job.status = "running"
            job.started_at = utcnow()
            session.commit()
            cidr, ports, method = job.cidr, list(job.ports), job.method

        try:
            if method == "nmap":
                hits = await scanner.scan_nmap(cidr, ports)
            else:
                hosts = scanner.expand_cidr(cidr, settings.scan_max_hosts)
                last = [0.0]

                def on_progress(frac: float) -> None:
                    if frac - last[0] < 0.02 and frac < 1.0:
                        return
                    last[0] = frac
                    with SessionLocal(bind=engine) as s:
                        j = s.get(ScanJob, job_id)
                        if j is not None and j.status == "running":
                            j.progress = frac
                            s.commit()
                    _publish_progress(job_id, frac, 0)

                hits = await scanner.scan_python(hosts, ports, on_progress=on_progress)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            log.warning("scan %s failed: %s", job_id, exc)
            with SessionLocal(bind=engine) as session:
                job = session.get(ScanJob, job_id)
                if job is not None and job.status == "running":
                    job.status, job.error, job.finished_at = "failed", str(exc), utcnow()
                    session.commit()
            return

        with SessionLocal(bind=engine) as session:
            job = session.get(ScanJob, job_id)
            if job is None or job.status != "running":
                status = job.status if job else "cancelled"
                return
            store_hits(session, job, hits)
            job.status, job.progress, job.hosts_found = "done", 1.0, len(hits)
            job.finished_at = utcnow()
            session.commit()
        status = "done"
        _publish_progress(job_id, 1.0, len(hits))
    except asyncio.CancelledError:
        status = "cancelled"
        with SessionLocal(bind=engine) as session:
            job = session.get(ScanJob, job_id)
            if job is not None and job.status in ("queued", "running"):
                job.status, job.finished_at = "cancelled", utcnow()
                session.commit()
        raise
    finally:
        _tasks.pop(job_id, None)
        events.publish({"type": "scan.finished", "job_id": job_id, "status": status})


def start_job(settings: Settings, job_id: int) -> asyncio.Task[None]:
    task = asyncio.create_task(run_job(settings, job_id))
    _tasks[job_id] = task
    task.add_done_callback(lambda _t: _tasks.pop(job_id, None))
    return task


def cancel_job(job_id: int) -> None:
    task = _tasks.get(job_id)
    if task is not None:
        task.cancel()
