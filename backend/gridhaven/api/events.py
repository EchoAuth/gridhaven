import asyncio
import json
from collections.abc import AsyncIterator, Awaitable, Callable
from typing import Any

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse

from gridhaven.checks import events

router = APIRouter(tags=["events"])


async def sse_stream(
    queue: asyncio.Queue[dict[str, Any]],
    is_disconnected: Callable[[], Awaitable[bool]],
    ping_s: float = 15.0,
) -> AsyncIterator[str]:
    """Yield SSE frames from a subscriber queue until the client disconnects."""
    yield "retry: 5000\n\n"
    while not await is_disconnected():
        try:
            event = await asyncio.wait_for(queue.get(), timeout=ping_s)
        except TimeoutError:
            yield ": ping\n\n"
            continue
        data = json.dumps(event, separators=(",", ":"))
        yield f"event: {event['type']}\ndata: {data}\n\n"


@router.get("/events", response_class=StreamingResponse)
async def stream_events(request: Request) -> StreamingResponse:
    """Server-Sent Events: live check state changes."""
    queue = events.subscribe()

    async def body() -> AsyncIterator[str]:
        try:
            async for frame in sse_stream(queue, request.is_disconnected):
                yield frame
        finally:
            events.unsubscribe(queue)

    return StreamingResponse(
        body(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
