"""Song files kept on Home Assistant so the speaker can play them.

The editor uploads a file (login required). The speaker later fetches it from a
link with no login, because speakers cannot log in; the long random file name is
the only key, the same way the keeper link works.
"""

from __future__ import annotations

import re
import secrets
from pathlib import Path
from typing import Any

from aiohttp import web

from homeassistant.components.http import HomeAssistantView
from homeassistant.core import HomeAssistant
from homeassistant.helpers.network import NoURLAvailableError, get_url

from .const import AUDIO_DIR, AUDIO_URL, FILE_URI_PREFIX

MAX_BYTES = 300 * 1024 * 1024
CHUNK = 256 * 1024

CONTENT_TYPES = {
    "mp3": "audio/mpeg",
    "m4a": "audio/mp4",
    "aac": "audio/aac",
    "wav": "audio/wav",
    "flac": "audio/flac",
    "ogg": "audio/ogg",
    "opus": "audio/ogg",
}
_KEY = re.compile(r"^[A-Za-z0-9_-]{16,64}\.(" + "|".join(CONTENT_TYPES) + r")$")


class AudioError(Exception):
    """A song file cannot be played. The message is shown to the user."""


def valid_key(key: str) -> bool:
    return bool(_KEY.match(key or ""))


def audio_dir(hass: HomeAssistant) -> Path:
    return Path(hass.config.path(AUDIO_DIR))


def audio_path(hass: HomeAssistant, key: str) -> Path | None:
    """Path of a stored file, or None if the key is not one of ours."""
    if not valid_key(key):
        return None
    return audio_dir(hass) / key


def is_file_uri(uri: str) -> bool:
    return str(uri or "").startswith(FILE_URI_PREFIX)


async def async_speaker_url(hass: HomeAssistant, key: str) -> str:
    """The link a speaker on the home network uses to fetch a stored file."""
    path = audio_path(hass, key)
    if path is None or not await hass.async_add_executor_job(path.is_file):
        raise AudioError(
            "The song file is not on Home Assistant. "
            "On the Song tab, switch the speaker to My file again."
        )
    try:
        base = get_url(
            hass,
            allow_internal=True,
            allow_external=False,
            allow_cloud=False,
            allow_ip=True,
            prefer_external=False,
        )
    except NoURLAvailableError as err:
        raise AudioError(
            "Home Assistant does not know its address on your home network. "
            "Set the local network address under Settings, System, Network."
        ) from err
    return f"{base.rstrip('/')}{AUDIO_URL}/{key}"


async def async_resolve_uri(hass: HomeAssistant, uri: str) -> str:
    """Turn a compiled song address into something the speaker can play."""
    if not is_file_uri(uri):
        return uri
    return await async_speaker_url(hass, uri[len(FILE_URI_PREFIX) :])


def _extension(name: str) -> str | None:
    ext = Path(str(name or "")).suffix.lower().lstrip(".")
    return ext if ext in CONTENT_TYPES else None


class LimelightAudioUploadView(HomeAssistantView):
    """POST the raw bytes of a song file. Login required."""

    url = AUDIO_URL
    name = "api:limelight:audio"
    requires_auth = True

    async def post(self, request: web.Request) -> web.Response:
        hass: HomeAssistant = request.app["hass"]
        ext = _extension(request.query.get("name", ""))
        if ext is None:
            return self.json_message(
                "Use an MP3, M4A, AAC, WAV, FLAC or OGG file.", 400
            )
        folder = audio_dir(hass)
        key = f"{secrets.token_urlsafe(24)}.{ext}"
        target = folder / key
        partial = folder / f"{key}.part"

        def _open() -> Any:
            folder.mkdir(parents=True, exist_ok=True)
            return partial.open("wb")

        handle = await hass.async_add_executor_job(_open)
        size = 0
        too_big = False
        try:
            async for chunk in request.content.iter_chunked(CHUNK):
                size += len(chunk)
                if size > MAX_BYTES:
                    too_big = True
                    break
                await hass.async_add_executor_job(handle.write, chunk)
        finally:
            await hass.async_add_executor_job(handle.close)

        if too_big or size == 0:
            await hass.async_add_executor_job(_unlink, partial)
            if too_big:
                return self.json_message("That file is too large.", 413)
            return self.json_message("The file was empty.", 400)

        await hass.async_add_executor_job(partial.replace, target)

        # Drop the file this one replaces, if the editor named it.
        old = audio_path(hass, request.query.get("replace", ""))
        if old is not None and old != target:
            await hass.async_add_executor_job(_unlink, old)
        return self.json({"key": key, "size": size})


class LimelightAudioFileView(HomeAssistantView):
    """GET a stored song file. No login: the speaker fetches this."""

    url = AUDIO_URL + "/{key}"
    name = "api:limelight:audio:file"
    requires_auth = False

    async def get(self, request: web.Request, key: str) -> web.StreamResponse:
        hass: HomeAssistant = request.app["hass"]
        path = audio_path(hass, key)
        if path is None or not await hass.async_add_executor_job(path.is_file):
            return web.Response(status=404, text="Not found")
        ext = key.rsplit(".", 1)[1]
        # FileResponse answers range requests, which speakers use to seek.
        return web.FileResponse(
            path,
            headers={
                "Content-Type": CONTENT_TYPES[ext],
                "Cache-Control": "no-store",
                "X-Robots-Tag": "noindex",
            },
        )

    head = get


def _unlink(path: Path) -> None:
    try:
        path.unlink()
    except OSError:
        pass
