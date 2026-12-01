from fastapi import APIRouter, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from gridhaven.api.deps import SessionDep, get_or_404, unprocessable
from gridhaven.models import Bond, Canvas, Link, Node
from gridhaven.schemas import LinkCreate, LinkRead, LinkUpdate

router = APIRouter(tags=["links"])


def _check_ends(session: Session, canvas_id: int, source_id: int, target_id: int) -> None:
    if source_id == target_id:
        raise unprocessable("a link cannot connect a node to itself")
    for name, node_id in (("source_id", source_id), ("target_id", target_id)):
        node = session.get(Node, node_id)
        if node is None or node.canvas_id != canvas_id:
            raise unprocessable(f"{name} {node_id} does not exist on this canvas")


@router.get("/canvases/{canvas_id}/links", response_model=list[LinkRead])
def list_links(canvas_id: int, session: SessionDep) -> list[Link]:
    get_or_404(session, Canvas, canvas_id)
    return list(session.scalars(select(Link).where(Link.canvas_id == canvas_id).order_by(Link.id)))


@router.post("/canvases/{canvas_id}/links", response_model=LinkRead, status_code=201)
def create_link(canvas_id: int, body: LinkCreate, session: SessionDep) -> Link:
    get_or_404(session, Canvas, canvas_id)
    _check_ends(session, canvas_id, body.source_id, body.target_id)
    link = Link(canvas_id=canvas_id, **body.model_dump())
    session.add(link)
    session.commit()
    return link


@router.get("/links/{link_id}", response_model=LinkRead)
def get_link(link_id: int, session: SessionDep) -> Link:
    return get_or_404(session, Link, link_id)


@router.patch("/links/{link_id}", response_model=LinkRead)
def update_link(link_id: int, body: LinkUpdate, session: SessionDep) -> Link:
    link = get_or_404(session, Link, link_id)
    data = body.model_dump(exclude_unset=True)
    _check_ends(
        session,
        link.canvas_id,
        data.get("source_id", link.source_id),
        data.get("target_id", link.target_id),
    )
    for key, value in data.items():
        setattr(link, key, value)
    session.commit()
    return link


@router.delete("/links/{link_id}", status_code=204)
def delete_link(link_id: int, session: SessionDep) -> Response:
    link = get_or_404(session, Link, link_id)
    if session.scalar(select(Bond.id).where(Bond.link_id == link_id)) is not None:
        raise HTTPException(status_code=409, detail="link belongs to a bond")
    session.delete(link)
    session.commit()
    return Response(status_code=204)
