from __future__ import annotations

import subprocess
from pathlib import Path

import pytest

from neuralfeed.media import ClipTooLongError, MediaError, is_webm, prepare, workspace

pytestmark = pytest.mark.anyio


async def test_audiovisual_clip_is_reencoded_and_probed(clips: dict[str, Path]) -> None:
    async with workspace() as workdir:
        prepared = await prepare(clips["av"].read_bytes(), workdir, max_duration_s=10)
        assert prepared.path.exists()
        assert prepared.path.suffix == ".mp4"
    assert prepared.modality == "audiovisual"
    assert prepared.duration_s == pytest.approx(2.0, abs=0.2)


async def test_audio_only_clip(clips: dict[str, Path]) -> None:
    async with workspace() as workdir:
        prepared = await prepare(clips["audio"].read_bytes(), workdir, max_duration_s=10)
    assert prepared.modality == "audio"


async def test_long_clip_is_rejected(clips: dict[str, Path]) -> None:
    async with workspace() as workdir:
        with pytest.raises(ClipTooLongError):
            await prepare(clips["av_long"].read_bytes(), workdir, max_duration_s=3)


async def test_undecodable_clip_is_rejected() -> None:
    async with workspace() as workdir:
        with pytest.raises(MediaError):
            await prepare(b"\x1a\x45\xdf\xa3" + b"\x00" * 2048, workdir, max_duration_s=10)


async def test_workspace_is_removed_even_on_error() -> None:
    used: list[Path] = []

    async def fail_inside() -> None:
        async with workspace() as workdir:
            used.append(workdir)
            (workdir / "clip.webm").write_bytes(b"x")
            raise RuntimeError

    with pytest.raises(RuntimeError):
        await fail_inside()
    assert not used[0].exists()


def _encoders() -> str:
    return subprocess.run(
        ["ffmpeg", "-hide_banner", "-encoders"],  # noqa: S607
        capture_output=True, text=True, check=True,
    ).stdout  # fmt: skip


@pytest.mark.parametrize(
    ("video", "audio"),
    [("libvpx", "libopus"), ("libvpx-vp9", "vorbis"), ("libsvtav1", "libopus")],
)
async def test_every_browser_webm_codec_decodes(tmp_path: Path, video: str, audio: str) -> None:
    missing = [codec for codec in (video, audio) if f" {codec} " not in _encoders()]
    if missing:
        pytest.skip(f"this ffmpeg cannot encode {missing}")
    clip = tmp_path / "clip.webm"
    subprocess.run(  # noqa: S603
        ["ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i", "testsrc=size=64x48:rate=5",  # noqa: S607
         "-f", "lavfi", "-i", "sine", "-t", "1", "-c:v", video, "-c:a", audio,
         "-strict", "experimental", "-ac", "2", str(clip)],
        check=True,
    )  # fmt: skip
    async with workspace() as workdir:
        prepared = await prepare(clip.read_bytes(), workdir, max_duration_s=10)
    assert prepared.modality == "audiovisual"


async def test_codecs_outside_the_webm_set_are_refused(tmp_path: Path) -> None:
    clip = tmp_path / "mpeg4.mkv"
    subprocess.run(  # noqa: S603
        ["ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i", "testsrc=size=64x48:rate=5",  # noqa: S607
         "-t", "1", "-c:v", "mpeg4", str(clip)],
        check=True,
    )  # fmt: skip
    async with workspace() as workdir:
        with pytest.raises(MediaError):
            await prepare(clip.read_bytes(), workdir, max_duration_s=10)


def test_magic_bytes() -> None:
    assert is_webm(b"\x1a\x45\xdf\xa3rest")
    assert not is_webm(b"\x00\x00\x00\x18ftypmp42")
    assert not is_webm(b"")
