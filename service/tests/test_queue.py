from __future__ import annotations

import asyncio
import threading
from functools import partial

import pytest

from neuralfeed.queue import InferenceQueue, QueueClosedError, QueueFullError

pytestmark = pytest.mark.anyio


async def test_jobs_run_one_at_a_time() -> None:
    queue = InferenceQueue(maxsize=8)
    queue.start()
    active, peak = 0, 0
    lock = threading.Lock()

    def job(value: int) -> int:
        nonlocal active, peak
        with lock:
            active += 1
            peak = max(peak, active)
        threading.Event().wait(0.01)
        with lock:
            active -= 1
        return value * 2

    results = await asyncio.gather(*(queue.submit(partial(job, v)) for v in range(5)))
    await queue.stop()
    assert results == [0, 2, 4, 6, 8]
    assert peak == 1


async def test_full_queue_rejects_at_once() -> None:
    queue = InferenceQueue(maxsize=1)
    queue.start()
    release = threading.Event()
    running = asyncio.create_task(queue.submit(release.wait))
    await asyncio.sleep(0.05)
    waiting = asyncio.create_task(queue.submit(lambda: True))
    await asyncio.sleep(0)
    with pytest.raises(QueueFullError):
        await queue.submit(lambda: True)
    release.set()
    assert await running is True
    assert await waiting is True
    await queue.stop()


async def test_job_errors_reach_the_caller() -> None:
    queue = InferenceQueue(maxsize=1)
    queue.start()

    def broken() -> None:
        raise RuntimeError("model failed")

    with pytest.raises(RuntimeError, match="model failed"):
        await queue.submit(broken)
    assert queue.running
    await queue.stop()
    assert not queue.running


async def test_stop_fails_jobs_still_waiting() -> None:
    queue = InferenceQueue(maxsize=2)
    queue.start()
    release = threading.Event()
    running = asyncio.create_task(queue.submit(release.wait))
    await asyncio.sleep(0.05)
    waiting = asyncio.create_task(queue.submit(lambda: True))
    await asyncio.sleep(0)
    await queue.stop()
    release.set()
    with pytest.raises(QueueClosedError):
        await waiting
    running.cancel()


async def test_stop_fails_the_job_being_run() -> None:
    queue = InferenceQueue(maxsize=1)
    queue.start()
    started, release = threading.Event(), threading.Event()

    def job() -> bool:
        started.set()
        return release.wait(5)

    running = asyncio.create_task(queue.submit(job))
    while not started.is_set():
        await asyncio.sleep(0.01)
    await queue.stop()
    release.set()
    with pytest.raises(QueueClosedError):
        await asyncio.wait_for(running, 1)
