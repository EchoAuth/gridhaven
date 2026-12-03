from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from gridhaven import agents as agent_logic
from gridhaven.api.agent_tokens import AgentSummary, summary_of
from gridhaven.api.deps import SessionDep, UserDep, get_or_404
from gridhaven.models import Agent, Node

router = APIRouter(prefix="/agents", tags=["agents"])


class AgentRename(BaseModel):
    name: str = Field(min_length=1, max_length=120)


@router.patch("/{agent_id}", response_model=AgentSummary)
def rename_agent(
    agent_id: int, body: AgentRename, _user: UserDep, session: SessionDep
) -> AgentSummary:
    agent = get_or_404(session, Agent, agent_id)
    name = body.name.strip()
    if not name:
        raise HTTPException(status_code=422, detail="Name must not be blank")
    if agent_logic.unique_name(session, name, exclude_id=agent.id) != name:
        raise HTTPException(status_code=409, detail="Name already used")
    agent.name = name
    node = session.get(Node, agent.node_id) if agent.node_id is not None else None
    if node is not None:
        node.label = name
    session.commit()
    if node is not None:
        from gridhaven import events_log

        events_log.notify(node.canvas_id)
    return summary_of(agent, datetime.now(UTC))
