from __future__ import annotations

from neuralfeed.cache import TTLCache, cache_key


class FakeClock:
    def __init__(self) -> None:
        self.now = 0.0

    def __call__(self) -> float:
        return self.now


def test_entries_expire_after_ttl() -> None:
    clock = FakeClock()
    cache: TTLCache[int] = TTLCache(max_entries=4, ttl_s=10, clock=clock)
    cache.put("a", 1)
    clock.now = 9.9
    assert cache.get("a") == 1
    clock.now = 10.0
    assert cache.get("a") is None
    assert len(cache) == 0


def test_least_recently_used_entry_is_evicted() -> None:
    cache: TTLCache[int] = TTLCache(max_entries=2, ttl_s=60)
    cache.put("a", 1)
    cache.put("b", 2)
    assert cache.get("a") == 1
    cache.put("c", 3)
    assert cache.get("b") is None
    assert cache.get("a") == 1
    assert cache.get("c") == 3


def test_zero_capacity_or_ttl_disables_the_cache() -> None:
    for cache in (TTLCache[int](max_entries=0, ttl_s=60), TTLCache[int](max_entries=4, ttl_s=0)):
        cache.put("a", 1)
        assert cache.get("a") is None


def test_key_binds_clip_id_and_bytes() -> None:
    assert cache_key("clip-1", b"abc") == cache_key("clip-1", b"abc")
    assert cache_key("clip-1", b"abc") != cache_key("clip-2", b"abc")
    assert cache_key("clip-1", b"abc") != cache_key("clip-1", b"abd")
    assert cache_key("ab", b"c") != cache_key("a", b"bc")
