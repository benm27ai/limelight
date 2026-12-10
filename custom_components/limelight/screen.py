"""The TV: videos played on a Chromecast-style media player (such as an LG TV's built-in cast).

Whatever was played last stays on screen: a looped video is sent again each time it ends.
The intro video plays once, and the engine waits for it to end before the song starts.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
from dataclasses import dataclass, field

from homeassistant.core import Event, HomeAssistant, callback
from homeassistant.helpers.event import async_track_state_change_event

from .audio import async_video_url, content_type
from .const import ASSET_URI_PREFIX, FILE_URI_PREFIX
from .hls import async_loop_url

_LOGGER = logging.getLogger(__name__)

QUICK_END = 3.0  # s; a looped video that keeps ending sooner than this is failing
MAX_QUICK_ENDS = 3
GONE_STATES = ("off", "unavailable")  # the TV left the cast app: someone took over


@dataclass
class TvItem:
    """One video on one player."""

    player: str
    url: str
    loop: bool
    mime: str
    started: asyncio.Event = field(default_factory=asyncio.Event)
    ended: asyncio.Event = field(default_factory=asyncio.Event)
    started_at: float = 0.0
    quick_ends: int = 0


class TvScreen:
    """Plays one video at a time on a TV and keeps looped ones going."""

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self._item: TvItem | None = None
        self._unsub = None
        self._watching: str | None = None

    @property
    def current(self) -> TvItem | None:
        return self._item

    async def async_play(self, player: str, uri: str, loop: bool = True) -> TvItem:
        """Play a stored or built-in video. Raises AudioError if it cannot be found.

        A looped video plays as a repeating playlist when it can (no break on the TV);
        otherwise it is sent again each time it ends.
        """
        url = await async_video_url(self.hass, uri)  # also checks the file is there
        mime = content_type(url)
        if loop:
            name = uri[len(ASSET_URI_PREFIX):] if uri.startswith(ASSET_URI_PREFIX) else (
                uri[len(FILE_URI_PREFIX):] if uri.startswith(FILE_URI_PREFIX) else None)
            playlist = await async_loop_url(self.hass, name) if name else None
            if playlist:
                url, mime = playlist, "application/x-mpegURL"
        previous = self._item
        item = TvItem(player, url, loop, mime)
        self._item = item
        if previous is not None:
            previous.ended.set()  # replaced
        self._watch(player)
        await self._load(item)
        return item

    async def async_off(self, player: str | None = None) -> None:
        """Close the TV's cast player, so the TV goes back to what it showed before."""
        item, self._item = self._item, None
        target = player or (item.player if item else None)
        if item is not None:
            item.ended.set()
        if target:
            await self._call("turn_off", {"entity_id": target})

    async def async_shutdown(self) -> None:
        if self._unsub:
            self._unsub()
        self._unsub = None
        self._watching = None
        if self._item is not None:
            self._item.ended.set()
        self._item = None

    # ----------------------------------------------------------------- internal

    async def _load(self, item: TvItem) -> None:
        await self._call(
            "play_media",
            {
                "entity_id": item.player,
                "media_content_id": item.url,
                "media_content_type": item.mime,
            },
        )

    async def _call(self, service: str, data: dict) -> None:
        try:
            await self.hass.services.async_call("media_player", service, data, blocking=False)
        except asyncio.CancelledError:
            raise
        except Exception as err:  # noqa: BLE001
            _LOGGER.warning("TV call media_player.%s failed: %s", service, err)

    def _watch(self, player: str) -> None:
        if self._watching == player:
            return
        if self._unsub:
            self._unsub()
        self._unsub = async_track_state_change_event(self.hass, [player], self._changed)
        self._watching = player

    @callback
    def _changed(self, event: Event) -> None:
        item = self._item
        new = event.data.get("new_state")
        if item is None or new is None or event.data.get("entity_id") != item.player:
            return
        now = self.hass.loop.time()
        if new.state == "playing":
            if not item.started.is_set():
                item.started_at = now
                item.started.set()
            return
        if not item.started.is_set():
            return  # still loading (a cast player reports idle, then buffering, first)
        if new.state in GONE_STATES:
            item.ended.set()
            if self._item is item:
                self._item = None
            return
        if new.state != "idle":
            return  # paused or buffering
        if item.loop:
            item.quick_ends = item.quick_ends + 1 if now - item.started_at < QUICK_END else 0
            if item.quick_ends < MAX_QUICK_ENDS:
                item.started.clear()  # wait for it to play again before acting on idle
                self.hass.async_create_background_task(self._load(item), "limelight tv loop")
                return
            _LOGGER.warning("The TV video keeps stopping straight away, so it is not looped again")
        item.ended.set()


async def async_wait(event: asyncio.Event, timeout: float) -> bool:
    """True if the event was set within the timeout."""
    with contextlib.suppress(TimeoutError):
        async with asyncio.timeout(timeout):
            await event.wait()
            return True
    return False
