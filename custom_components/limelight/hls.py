"""Seamless looping on a Chromecast: a video cut into pieces, listed over and over in a playlist.

Sending a video again when it ends makes a cast player show its progress bar. A playlist that
lists the same pieces many times over (with a discontinuity mark between rounds) plays as one long
video instead, with no break. The pieces are cut once with ffmpeg, without re-encoding.

A video may say where its loop starts (an answer video plays its reveal once, then repeats the
rest): an MP4 comment `limelight-loop-from=<seconds>`.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
import shutil
from pathlib import Path

from aiohttp import web

from homeassistant.components.http import HomeAssistantView
from homeassistant.core import HomeAssistant

from .audio import VIDEO_EXTENSIONS, audio_dir, audio_path, local_base
from .const import ASSETS_HLS_DIR, HLS_URL, LOOP_URL

_LOGGER = logging.getLogger(__name__)

PIECE_SECONDS = 6
LOOP_HOURS = 8  # how long a looping playlist runs before the player reaches its end
SEGMENT = re.compile(r"^seg\d{3}\.ts$")
_LOOP_FROM = re.compile(r"limelight-loop-from=([0-9]+(?:\.[0-9]+)?)")
_locks: dict[str, asyncio.Lock] = {}


def hls_folder(hass: HomeAssistant, name: str) -> Path | None:
    """Folder holding the pieces of a stored video (or a built-in one), or None."""
    if name == "black":
        return Path(__file__).parent / ASSETS_HLS_DIR / "black"
    path = audio_path(hass, name)
    if path is None or name.rsplit(".", 1)[-1] not in VIDEO_EXTENSIONS:
        return None
    return audio_dir(hass) / f"{name}.hls"


def _ffmpeg() -> str | None:
    return shutil.which("ffmpeg")


async def async_prepare(hass: HomeAssistant, key: str) -> bool:
    """Cut a stored video into pieces (once). True when its pieces are ready."""
    folder = hls_folder(hass, key)
    if folder is None:
        return False
    if key == "black" or await hass.async_add_executor_job((folder / "base.m3u8").is_file):
        return True
    source = audio_path(hass, key)
    if source is None or not await hass.async_add_executor_job(source.is_file):
        return False
    binary = _ffmpeg()
    if binary is None:
        _LOGGER.warning("ffmpeg is not available, so looping videos restart instead of looping smoothly")
        return False
    lock = _locks.setdefault(key, asyncio.Lock())
    async with lock:
        if await hass.async_add_executor_job((folder / "base.m3u8").is_file):
            return True
        work = folder.with_name(folder.name + ".part")
        await hass.async_add_executor_job(_fresh_dir, work)
        proc = await asyncio.create_subprocess_exec(
            binary, "-hide_banner", "-y", "-i", str(source), "-map", "0:v:0", "-map", "0:a?",
            "-c", "copy", "-f", "hls", "-hls_time", str(PIECE_SECONDS), "-hls_list_size", "0",
            "-hls_playlist_type", "vod", "-hls_segment_filename", str(work / "seg%03d.ts"),
            str(work / "base.m3u8"),
            stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE,
        )
        _, err = await proc.communicate()
        text = err.decode("utf-8", "replace")
        if proc.returncode != 0:
            _LOGGER.warning("Could not prepare %s for smooth looping: %s", key, text[-400:])
            await hass.async_add_executor_job(shutil.rmtree, work, True)
            return False
        found = _LOOP_FROM.search(text)
        meta = {"loopFrom": float(found.group(1)) if found else 0.0}
        await hass.async_add_executor_job(_finish, work, folder, meta)
    return True


def _fresh_dir(path: Path) -> None:
    shutil.rmtree(path, ignore_errors=True)
    path.mkdir(parents=True)


def _finish(work: Path, folder: Path, meta: dict) -> None:
    (work / "loop.json").write_text(json.dumps(meta))
    shutil.rmtree(folder, ignore_errors=True)
    work.replace(folder)


def read_pieces(folder: Path) -> tuple[list[tuple[float, str]], float]:
    """(seconds, file name) of each piece in order, and where the loop starts."""
    pieces: list[tuple[float, str]] = []
    pending: float | None = None
    for line in (folder / "base.m3u8").read_text().splitlines():
        line = line.strip()
        if line.startswith("#EXTINF:"):
            pending = float(line[8:].split(",", 1)[0])
        elif line and not line.startswith("#") and pending is not None:
            if SEGMENT.match(line):
                pieces.append((pending, line))
            pending = None
    loop_from = 0.0
    meta = folder / "loop.json"
    if meta.is_file():
        loop_from = float(json.loads(meta.read_text()).get("loopFrom") or 0.0)
    return pieces, loop_from


def build_playlist(pieces: list[tuple[float, str]], loop_from: float, url_prefix: str,
                   hours: float = LOOP_HOURS) -> str:
    """A playlist that plays the pieces before loop_from once, then the rest over and over."""
    if not pieces:
        return "#EXTM3U\n#EXT-X-ENDLIST\n"
    start, t = 0, 0.0
    for i, (secs, _) in enumerate(pieces):
        if t >= loop_from - 0.05:
            start = i
            break
        t += secs
    else:
        start = 0
    head, loop = pieces[:start], pieces[start:] or pieces
    round_secs = sum(s for s, _ in loop) or 1.0
    rounds = max(1, int(hours * 3600 / round_secs))
    target = max(1, int(max(s for s, _ in pieces) + 0.999))
    out = ["#EXTM3U", "#EXT-X-VERSION:3", f"#EXT-X-TARGETDURATION:{target}",
           "#EXT-X-MEDIA-SEQUENCE:0", "#EXT-X-PLAYLIST-TYPE:VOD"]
    for secs, name in head:
        out += [f"#EXTINF:{secs:.6f},", f"{url_prefix}/{name}"]
    for n in range(rounds):
        if n:  # each new round starts the loop's timestamps again (the head flows straight in)
            out.append("#EXT-X-DISCONTINUITY")
        for secs, name in loop:
            out += [f"#EXTINF:{secs:.6f},", f"{url_prefix}/{name}"]
    out.append("#EXT-X-ENDLIST")
    return "\n".join(out) + "\n"


async def async_loop_url(hass: HomeAssistant, name: str) -> str | None:
    """The repeating playlist's address for a stored video key or 'black', or None if it cannot loop."""
    if not await async_prepare(hass, name):
        return None
    return f"{local_base(hass)}{LOOP_URL}/{name}.m3u8"


# Cast players fetch playlists and their pieces from a web page of their own, so these answers
# must allow other sites to read them. They need no login (a TV cannot log in); the long random
# video name is the key, as for song files.
CORS = {"Access-Control-Allow-Origin": "*", "Cache-Control": "no-store", "X-Robots-Tag": "noindex"}


class LimelightLoopView(HomeAssistantView):
    """GET a repeating playlist: /api/limelight/loop/<video key or black>.m3u8"""

    url = LOOP_URL + "/{name}"
    name = "api:limelight:loop"
    requires_auth = False

    async def get(self, request: web.Request, name: str) -> web.Response:
        hass: HomeAssistant = request.app["hass"]
        if not name.endswith(".m3u8"):
            return web.Response(status=404, text="Not found")
        key = name[: -len(".m3u8")]
        folder = hls_folder(hass, key)
        if folder is None or not await async_prepare(hass, key):
            return web.Response(status=404, text="Not found")
        pieces, loop_from = await hass.async_add_executor_job(read_pieces, folder)
        text = build_playlist(pieces, loop_from, f"{HLS_URL}/{key}")
        return web.Response(text=text, content_type="application/vnd.apple.mpegurl", headers=CORS)


class LimelightHlsView(HomeAssistantView):
    """GET one piece of a looping video: /api/limelight/hls/<video key or black>/seg000.ts"""

    url = HLS_URL + "/{name}/{piece}"
    name = "api:limelight:hls"
    requires_auth = False

    async def get(self, request: web.Request, name: str, piece: str) -> web.StreamResponse:
        hass: HomeAssistant = request.app["hass"]
        folder = hls_folder(hass, name)
        if folder is None or not SEGMENT.match(piece):
            return web.Response(status=404, text="Not found")
        path = folder / piece
        if not await hass.async_add_executor_job(path.is_file):
            return web.Response(status=404, text="Not found")
        return web.FileResponse(path, headers={**CORS, "Content-Type": "video/mp2t"})
