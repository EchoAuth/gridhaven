"""In-memory throttle for failed logins. Per process: a restart clears it."""

import math
import threading
import time
from collections import deque
from collections.abc import Callable

MAX_KEYS = 10_000


class LoginThrottle:
    """Sliding window of failed attempts per key (an address or a username)."""

    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._clock = clock
        self._fails: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def _live(self, key: str, window_s: int) -> deque[float] | None:
        q = self._fails.get(key)
        if q is None:
            return None
        cutoff = self._clock() - window_s
        while q and q[0] <= cutoff:
            q.popleft()
        if not q:
            del self._fails[key]
            return None
        return q

    def retry_after(self, key: str, limit: int, window_s: int) -> int:
        """Seconds until `key` may try again; 0 when it is not blocked or `limit` is 0 or less."""
        if limit <= 0:
            return 0
        with self._lock:
            q = self._live(key, window_s)
            if q is None or len(q) < limit:
                return 0
            return max(1, math.ceil(q[len(q) - limit] + window_s - self._clock()))

    def record_failure(self, key: str, window_s: int) -> None:
        with self._lock:
            if len(self._fails) >= MAX_KEYS:
                for stale in list(self._fails):
                    self._live(stale, window_s)
            self._fails.setdefault(key, deque()).append(self._clock())

    def reset(self, key: str) -> None:
        with self._lock:
            self._fails.pop(key, None)

    def clear(self) -> None:
        with self._lock:
            self._fails.clear()


login_throttle = LoginThrottle()
