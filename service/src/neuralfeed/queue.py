"""A bounded queue of inference jobs drained by one worker.

One GPU processes one clip at a time, so jobs run sequentially in a worker thread.
When the queue is full, submit() fails at once and the API answers 503.
"""

from __future__ import annotations

import asyncio
import contextlib
from collections.abc import Callable
from typing import Any, TypeVar, cast

import structlog

T = TypeVar("T")
log = structlog.get_logger(__name__)


class QueueFullError(Exception):
    """No room for another job."""


class QueueClosedError(QueueFullError):
    """The worker stopped before the job ran."""


class InferenceQueue:
    def __init__(self, maxsize: int) -> None:
        self._jobs: asyncio.Queue[tuple[Callable[[], Any], asyncio.Future[Any]]] = asyncio.Queue(
            maxsize
        )
        self._worker: asyncio.Task[None] | None = None

    @property
    def pending(self) -> int:
        """Jobs waiting for the worker, not counting the one it is running."""
        return self._jobs.qsize()

    @property
    def running(self) -> bool:
        return self._worker is not None and not self._worker.done()

    def start(self) -> None:
        self._worker = asyncio.create_task(self._drain(), name="inference-worker")

    async def stop(self) -> None:
        """Stop the worker and fail the running job and every waiting one, so no request hangs."""
        if self._worker is not None:
            self._worker.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._worker
        while not self._jobs.empty():
            _, future = self._jobs.get_nowait()
            if not future.done():
                future.set_exception(QueueClosedError())

    async def submit(self, job: Callable[[], T]) -> T:
        """Queue a blocking job and wait for its result. Raises QueueFullError."""
        future: asyncio.Future[Any] = asyncio.get_running_loop().create_future()
        try:
            self._jobs.put_nowait((job, future))
        except asyncio.QueueFull:
            raise QueueFullError from None
        return cast(T, await future)

    async def _drain(self) -> None:
        while True:
            job, future = await self._jobs.get()
            try:
                if not future.cancelled():
                    future.set_result(await asyncio.to_thread(job))
            except asyncio.CancelledError:
                # stop() during inference: the request gets 503, not a hang.
                if not future.done():
                    future.set_exception(QueueClosedError())
                raise
            except Exception as error:  # noqa: BLE001 - handed to the waiting request
                if not future.cancelled():
                    future.set_exception(error)
            finally:
                self._jobs.task_done()
