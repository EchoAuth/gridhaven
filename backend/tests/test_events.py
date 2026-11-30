import asyncio

from fastapi.testclient import TestClient

from gridhaven.api.events import sse_stream
from gridhaven.checks import events


async def _never() -> bool:
    return False


def test_retry_frame_first_then_event_frame() -> None:
    async def run() -> list[str]:
        queue = events.subscribe()
        try:
            stream = sse_stream(queue, _never)
            first = await anext(stream)
            events.publish({"type": "check_state", "check_id": 1, "state": "down"})
            second = await anext(stream)
            await stream.aclose()
            return [first, second]
        finally:
            events.unsubscribe(queue)

    first, second = asyncio.run(run())
    assert first == "retry: 5000\n\n"
    assert second == (
        'event: check_state\ndata: {"type":"check_state","check_id":1,"state":"down"}\n\n'
    )


def test_ping_on_idle() -> None:
    async def run() -> str:
        stream = sse_stream(asyncio.Queue(), _never, ping_s=0.01)
        await anext(stream)
        frame = await anext(stream)
        await stream.aclose()
        return frame

    assert asyncio.run(run()) == ": ping\n\n"


def test_ends_when_disconnected_and_unsubscribes() -> None:
    async def run() -> list[str]:
        queue = events.subscribe()
        calls = 0

        async def gone() -> bool:
            nonlocal calls
            calls += 1
            return calls > 1

        events.publish({"type": "check_state", "n": 1})
        try:
            return [f async for f in sse_stream(queue, gone)]
        finally:
            events.unsubscribe(queue)
            assert queue not in events._subscribers

    frames = asyncio.run(run())
    assert frames[0] == "retry: 5000\n\n"
    assert len(frames) == 2


def test_endpoint_in_openapi(client: TestClient) -> None:
    spec = client.get("/api/openapi.json").json()
    assert spec["paths"]["/api/events"]["get"]["tags"] == ["events"]
