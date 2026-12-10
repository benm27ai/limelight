"""Seamless looping: videos cut into pieces and listed over and over in a playlist."""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

import pytest

from custom_components.limelight import hls
from custom_components.limelight.const import AUDIO_DIR

KEY = "q" * 32 + ".mp4"
needs_ffmpeg = pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg not installed")


def _pieces(n, secs=6.0):
    return [(secs, f"seg{i:03d}.ts") for i in range(n)]


def test_playlist_repeats_the_whole_video_with_a_mark_between_rounds():
    text = hls.build_playlist(_pieces(2), 0.0, "/api/limelight/hls/k", hours=36 / 3600)
    lines = text.splitlines()
    assert lines[:5] == ["#EXTM3U", "#EXT-X-VERSION:3", "#EXT-X-TARGETDURATION:6",
                         "#EXT-X-MEDIA-SEQUENCE:0", "#EXT-X-PLAYLIST-TYPE:VOD"]
    assert lines[-1] == "#EXT-X-ENDLIST"
    urls = [x for x in lines if x.startswith("/api/")]
    assert urls == ["/api/limelight/hls/k/seg000.ts", "/api/limelight/hls/k/seg001.ts"] * 3  # 36 s
    assert text.count("#EXT-X-DISCONTINUITY") == 2  # between rounds only


def test_playlist_plays_the_part_before_the_loop_once():
    text = hls.build_playlist(_pieces(5), 6.0, "/p", hours=48 / 3600)
    urls = [x.split("/")[-1] for x in text.splitlines() if x.startswith("/p/")]
    assert urls[:5] == ["seg000.ts", "seg001.ts", "seg002.ts", "seg003.ts", "seg004.ts"]
    assert urls[5:] == ["seg001.ts", "seg002.ts", "seg003.ts", "seg004.ts"]  # 2 rounds of 24 s
    # no mark where the head flows into the loop, one between the two rounds
    assert text.count("#EXT-X-DISCONTINUITY") == 1


def test_an_empty_video_gives_an_empty_playlist():
    assert hls.build_playlist([], 0.0, "/p") == "#EXTM3U\n#EXT-X-ENDLIST\n"


def test_eight_hours_by_default():
    text = hls.build_playlist(_pieces(10), 0.0, "/p")
    assert text.count("#EXTINF") * 6 >= hls.LOOP_HOURS * 3600


def test_the_built_in_black_video_is_ready_cut():
    folder = hls.hls_folder(None, "black")
    pieces, loop_from = hls.read_pieces(folder)
    assert len(pieces) >= 2 and loop_from == 0.0
    assert all((folder / name).is_file() for _, name in pieces)


def _make_video(path: Path, seconds: int, loop_from: float | None = None) -> None:
    args = ["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", f"color=c=red:s=160x90:r=10:d={seconds}",
            "-c:v", "libx264", "-g", "10", "-pix_fmt", "yuv420p"]
    if loop_from is not None:
        args += ["-metadata", f"comment=limelight-loop-from={loop_from}"]
    subprocess.run([*args, str(path)], check=True)


@pytest.fixture
def stored(hass):
    """The song and video folder. The test kit shares it between tests, so clean up after."""
    folder = Path(hass.config.path(AUDIO_DIR))
    folder.mkdir(parents=True, exist_ok=True)
    before = set(folder.iterdir())
    yield folder
    for path in set(folder.iterdir()) - before:
        shutil.rmtree(path, ignore_errors=True) if path.is_dir() else path.unlink(missing_ok=True)


@needs_ffmpeg
async def test_prepare_cuts_a_stored_video_once_and_reads_its_loop_start(hass, stored):
    _make_video(stored / KEY, 14, loop_from=6)
    assert await hls.async_prepare(hass, KEY)
    folder = hls.hls_folder(hass, KEY)
    pieces, loop_from = hls.read_pieces(folder)
    assert loop_from == 6.0
    assert sum(s for s, _ in pieces) == pytest.approx(14, abs=0.2)
    first = (folder / "base.m3u8").stat().st_mtime_ns
    assert await hls.async_prepare(hass, KEY)  # already done: nothing redone
    assert (folder / "base.m3u8").stat().st_mtime_ns == first


@needs_ffmpeg
async def test_prepare_refuses_what_is_not_a_video(hass, stored):
    key = "r" * 32 + ".mp4"
    (stored / key).write_bytes(b"not a video")
    assert not await hls.async_prepare(hass, key)
    assert not hls.hls_folder(hass, key).exists()
    assert not await hls.async_prepare(hass, "x" * 32 + ".mp3")  # a song
    assert not await hls.async_prepare(hass, "../secrets.yaml")


@needs_ffmpeg
async def test_playlist_and_pieces_are_served_without_login_and_to_other_sites(
    hass, setup_integration, hass_client_no_auth, stored
):
    _make_video(stored / KEY, 8)
    http = await hass_client_no_auth()
    r = await http.get(f"/api/limelight/loop/{KEY}.m3u8")
    assert r.status == 200
    assert r.headers["Content-Type"].startswith("application/vnd.apple.mpegurl")
    assert r.headers["Access-Control-Allow-Origin"] == "*"
    text = await r.text()
    first = next(x for x in text.splitlines() if x.startswith("/api/limelight/hls/"))
    assert first == f"/api/limelight/hls/{KEY}/seg000.ts"
    r = await http.get(first)
    assert r.status == 200 and r.headers["Content-Type"] == "video/mp2t"
    assert r.headers["Access-Control-Allow-Origin"] == "*"
    r = await http.get("/api/limelight/loop/black.m3u8")
    assert r.status == 200 and "/api/limelight/hls/black/seg000.ts" in await r.text()
    assert (await http.get("/api/limelight/hls/black/seg000.ts")).status == 200


async def test_bad_names_are_not_found(hass, setup_integration, hass_client_no_auth):
    http = await hass_client_no_auth()
    for url in ("/api/limelight/loop/black", "/api/limelight/loop/nope.m3u8",
                f"/api/limelight/hls/{'s' * 32}.mp4/seg000.ts", "/api/limelight/hls/black/base.m3u8",
                "/api/limelight/hls/black/..%2F..%2Fmanifest.json"):
        assert (await http.get(url)).status in (400, 404), url
