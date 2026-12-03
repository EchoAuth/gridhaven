"""Pacing for agent reports: interval jitter and a global token bucket."""

import random
import threading
import time
from collections.abc import Callable

MIN_INTERVAL_S = 5
MAX_JITTER_PCT = 50


def jittered_interval(interval_s: int, pct: int, rng: random.Random | None = None) -> int:
    """Spread `interval_s` uniformly by +/- `pct` percent (clamped 0..50), never below 5 s."""
    pct = min(MAX_JITTER_PCT, pct)
    if pct <= 0:
        return interval_s
    spread = interval_s * pct / 100
    value = (rng or random).uniform(interval_s - spread, interval_s + spread)
    return max(MIN_INTERVAL_S, round(value))


class IngestLimiter:
    """Thread-safe token bucket. `rate_per_s <= 0` means unlimited."""

    def __init__(
        self, rate_per_s: float, burst: int, clock: Callable[[], float] = time.monotonic
    ) -> None:
        self.rate = rate_per_s
        self.burst = max(1, burst)
        self._clock = clock
        self._lock = threading.Lock()
        self._tokens = float(self.burst)
        self._stamp = clock()

    def take(self) -> float | None:
        """Take a token: None on success, else seconds until one is available."""
        if self.rate <= 0:
            return None
        with self._lock:
            now = self._clock()
            elapsed = max(0.0, now - self._stamp)
            self._stamp = now
            self._tokens = min(float(self.burst), self._tokens + elapsed * self.rate)
            if self._tokens >= 1:
                self._tokens -= 1
                return None
            return (1 - self._tokens) / self.rate

    def reset(self) -> None:
        with self._lock:
            self._tokens = float(self.burst)
            self._stamp = self._clock()


_limiter: IngestLimiter | None = None
_limiter_lock = threading.Lock()


def get_limiter() -> IngestLimiter:
    global _limiter
    with _limiter_lock:
        if _limiter is None:
            from gridhaven.config import get_settings

            s = get_settings()
            _limiter = IngestLimiter(s.agent_ingest_per_s, s.agent_ingest_burst)
        return _limiter


def reset_limiter() -> None:
    global _limiter
    with _limiter_lock:
        _limiter = None
