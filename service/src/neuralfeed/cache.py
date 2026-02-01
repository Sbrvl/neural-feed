"""In-memory TTL + LRU cache of analysis results (decision D8).

Keys bind the client's random clip_id to the clip bytes, so only the client that
uploaded a clip can hit its entry, and a retry with different bytes never gets a
stale result. Only scores are stored, never clip content.
"""

from __future__ import annotations

import hashlib
import time
from collections import OrderedDict
from collections.abc import Callable
from typing import Generic, TypeVar

V = TypeVar("V")


def cache_key(clip_id: str, clip: bytes) -> str:
    """sha256(clip_id || 0x00 || clip bytes); clip ids cannot contain NUL."""
    return hashlib.sha256(clip_id.encode() + b"\x00" + clip).hexdigest()


class TTLCache(Generic[V]):
    def __init__(
        self,
        max_entries: int,
        ttl_s: float,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._entries: OrderedDict[str, tuple[float, V]] = OrderedDict()
        self._max_entries = max_entries
        self._ttl_s = ttl_s
        self._clock = clock

    def __len__(self) -> int:
        return len(self._entries)

    def get(self, key: str) -> V | None:
        entry = self._entries.get(key)
        if entry is None:
            return None
        expires_at, value = entry
        if self._clock() >= expires_at:
            del self._entries[key]
            return None
        self._entries.move_to_end(key)
        return value

    def put(self, key: str, value: V) -> None:
        if self._max_entries == 0 or self._ttl_s == 0:
            return
        self._entries[key] = (self._clock() + self._ttl_s, value)
        self._entries.move_to_end(key)
        while len(self._entries) > self._max_entries:
            self._entries.popitem(last=False)
