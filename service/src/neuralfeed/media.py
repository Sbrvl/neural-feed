"""Validation and normalisation of uploaded clips with ffmpeg.

Chrome's MediaRecorder writes WebM without a duration header, so every clip is
re-encoded to a small MP4 (capped one second past the duration limit) and the
duration is read from that file. ffmpeg only reads local files, never stdin,
and every call has a timeout.
"""

from __future__ import annotations

import asyncio
import json
import shutil
import tempfile
from collections.abc import AsyncIterator, Sequence
from contextlib import asynccontextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Final

from neuralfeed.scoring import Modality

WEBM_MAGIC: Final = b"\x1a\x45\xdf\xa3"
TRANSCODE_TIMEOUT_S: Final = 120.0
PROBE_TIMEOUT_S: Final = 15.0
SAFE_INPUT: Final = ("-nostdin", "-protocol_whitelist", "file")
# Only the codecs browsers record into WebM reach a decoder. The whitelist matches
# decoder names, so it lists the native and library decoders ffmpeg may pick for each.
WEBM_DECODERS: Final = (
    "vp8", "libvpx", "vp9", "libvpx-vp9", "av1", "libdav1d", "libaom-av1",
    "h264", "opus", "libopus", "vorbis", "libvorbis",
)  # fmt: skip
WEBM_INPUT: Final = ("-f", "matroska", "-codec_whitelist", ",".join(WEBM_DECODERS))


class MediaError(Exception):
    """The clip could not be decoded."""


class ClipTooLongError(Exception):
    def __init__(self, limit_s: int) -> None:
        super().__init__(f"clip is longer than {limit_s} s")
        self.limit_s = limit_s


@dataclass(frozen=True)
class PreparedClip:
    path: Path
    duration_s: float
    modality: Modality


def is_webm(head: bytes) -> bool:
    """True if the bytes start with the EBML header used by WebM and Matroska."""
    return head.startswith(WEBM_MAGIC)


@asynccontextmanager
async def workspace() -> AsyncIterator[Path]:
    """A private temporary directory, removed when the request ends."""
    path = Path(tempfile.mkdtemp(prefix="neuralfeed-"))
    try:
        yield path
    finally:
        shutil.rmtree(path, ignore_errors=True)


async def prepare(clip: bytes, workdir: Path, max_duration_s: int) -> PreparedClip:
    """Write, re-encode and probe a clip. Raises MediaError or ClipTooLongError."""
    source = workdir / "clip.webm"
    target = workdir / "clip.mp4"
    source.write_bytes(clip)
    await _run(
        [
            "ffmpeg", *SAFE_INPUT, *WEBM_INPUT, "-v", "error", "-i", str(source),
            "-t", str(max_duration_s + 1), "-map", "0:v:0?", "-map", "0:a:0?",
            "-vf", "scale=640:-2", "-c:v", "libx264", "-preset", "veryfast",
            "-c:a", "aac", "-movflags", "+faststart", str(target),
        ],
        TRANSCODE_TIMEOUT_S,
    )  # fmt: skip
    probe = json.loads(
        await _run(
            [
                "ffprobe", "-v", "error", "-protocol_whitelist", "file",
                "-show_entries", "format=duration:stream=codec_type", "-of", "json", str(target),
            ],
            PROBE_TIMEOUT_S,
        )
    )  # fmt: skip
    kinds = {stream.get("codec_type") for stream in probe.get("streams", [])}
    if "audio" not in kinds and "video" not in kinds:
        raise MediaError("clip has no audio or video stream")
    duration = float(probe.get("format", {}).get("duration", 0.0))
    if duration <= 0:
        raise MediaError("clip has no duration")
    if duration > max_duration_s:
        raise ClipTooLongError(max_duration_s)
    return PreparedClip(
        path=target, duration_s=duration, modality="audiovisual" if "video" in kinds else "audio"
    )


async def _run(args: Sequence[str], timeout_s: float) -> str:
    process = await asyncio.create_subprocess_exec(
        *args,
        stdin=asyncio.subprocess.DEVNULL,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    try:
        stdout, stderr = await asyncio.wait_for(process.communicate(), timeout_s)
    except TimeoutError:
        raise MediaError(f"{args[0]} timed out after {timeout_s:.0f} s") from None
    finally:
        if process.returncode is None:  # timed out or the request was cancelled
            process.kill()
            await process.wait()
    if process.returncode != 0:
        detail = stderr.decode(errors="replace").strip().splitlines()
        raise MediaError(
            f"{args[0]} could not read the clip: {detail[-1] if detail else 'no detail'}"
        )
    return stdout.decode()
