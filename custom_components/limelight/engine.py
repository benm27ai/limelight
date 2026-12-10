"""The Limelight playback engine: plays compiled cue lists in time with a speaker."""

from __future__ import annotations

import asyncio
import contextlib
import logging
import time
from collections.abc import Awaitable, Callable
from typing import Any

from homeassistant.core import Event, HomeAssistant, callback
from homeassistant.helpers.event import async_track_state_change_event
from homeassistant.util import dt as dt_util

from .audio import AudioError, async_resolve_uri
from .const import ASSET_URI_PREFIX, SNAPSHOT_SCENE_ENTITY, SNAPSHOT_SCENE_ID
from .screen import TvScreen, async_wait
from .storage import LimelightStorage
from .sync import PositionLock, PositionSource, make_source, poll_interval

_LOGGER = logging.getLogger(__name__)

# Timing constants. Tests shorten these by monkeypatching the module attributes.
SPEAKER_TIMEOUT = 15.0  # wait for the speaker to report "playing"
FRESH_FALLBACK = 3.0  # proceed if "playing" held this long with no sign of change
PLAY_NUDGE_AFTER = 2.0  # the speaker took the song but has not started: nudge it
PLAY_NUDGE_EVERY = 3.0  # ...and again this often until it plays or times out
UNCERTAIN_WIDTH = 0.35  # hold early cues until the lock is narrower than this (s)
UNCERTAIN_MAX = 1.5  # ...or until this long after the song started playing
PAUSE_TIMEOUT = 3.0  # longest wait for the speaker to finish pausing before unmuting
SEEK_TIMEOUT = 3.0  # wait for the speaker to reach the seek target
SEEK_POLL = 0.1
FRESH_POLL = 0.02
FAST_POLL = 0.12  # position poll interval for the first FAST_WINDOW seconds
FAST_WINDOW = 6.0
SLOW_POLL = 1.0
SCHED_STEP = 0.1  # longest sleep while waiting for a cue (estimate may move)
RESEND_INTERVAL = 2.0
RESEND_DURATION = 10.0
STATUS_INTERVAL = 1.0
NUDGE_LIMIT_MS = 5000
INTRO_START_TIMEOUT = 20.0  # the TV must start the intro video within this long
INTRO_GRACE = 15.0  # wait this much past the intro's length for it to end
INTRO_MAX = 900.0  # if the intro's length is unknown

ACTIVE_STATES = ("intro", "starting", "running", "jumping")

SourceFactory = Callable[[HomeAssistant, str], Awaitable[PositionSource]]
Listener = Callable[[dict[str, Any]], None]


class EngineError(Exception):
    """Raised to the caller when a show cannot be started."""


class _ShowFailure(Exception):
    """A planned failure inside a run. The message is shown to the user."""


def _hex_to_rgb(value: str) -> list[int]:
    value = value.lstrip("#")
    return [int(value[i : i + 2], 16) for i in (0, 2, 4)]


def _domain_of(entity_id: str) -> str:
    return entity_id.split(".", 1)[0]


class Engine:
    """Runs one show at a time."""

    def __init__(
        self,
        hass: HomeAssistant,
        storage: LimelightStorage,
        source_factory: SourceFactory | None = None,
    ) -> None:
        self.hass = hass
        self.storage = storage
        self.source_factory: SourceFactory = source_factory or make_source
        self._listeners: list[Listener] = []

        self._state = "idle"
        self._message = ""
        self._show_id: str | None = None
        self._rehearsal = False
        self._segment_index = 0
        self.nudge_ms = 0
        self._compiled: dict[str, Any] | None = None
        self._speaker: str | None = None
        self._snapshot_taken = False

        self._task: asyncio.Task | None = None
        self._bg: set[asyncio.Task] = set()
        self.tv = TvScreen(hass)

        self._seg: dict[str, Any] | None = None
        self._lock = PositionLock()
        self._fallback_s: float | None = None
        self._local_start = 0.0
        self._final_t: float | None = None
        self._played_at = 0.0

    # ------------------------------------------------------------------ status

    @property
    def state(self) -> str:
        return self._state

    def _song_start(self) -> float | None:
        estimate = self._lock.estimate()
        return estimate if estimate is not None else self._fallback_s

    def _segment_t0(self) -> float | None:
        """Monotonic moment at which the song position equals the segment's in point."""
        start = self._song_start()
        if start is None or self._seg is None:
            return None
        return start + float(self._seg.get("in", 0))

    def status(self) -> dict[str, Any]:
        t = 0.0
        seg = self._seg
        if self._final_t is not None:
            t = self._final_t
        elif seg is not None:
            show_start = float(seg.get("showStart", 0))
            t0 = self._segment_t0()
            if t0 is None or self._state in ("intro", "starting", "jumping"):
                t = show_start + self._local_start
            else:
                elapsed = self.hass.loop.time() - t0
                t = show_start + min(max(elapsed, 0.0), float(seg.get("dur", 0)))
        width = self._lock.width()
        return {
            "state": self._state,
            "show_id": self._show_id,
            "rehearsal": self._rehearsal,
            "segment_index": self._segment_index,
            "t": round(t, 3),
            "ts": time.time(),
            "lock": {
                "quality": self._lock.quality(),
                "width_ms": round(width * 1000, 1) if width is not None else 0,
            },
            "nudge_ms": self.nudge_ms,
            "message": self._message,
        }

    def subscribe(self, listener: Listener) -> Callable[[], None]:
        self._listeners.append(listener)

        def _unsub() -> None:
            if listener in self._listeners:
                self._listeners.remove(listener)

        return _unsub

    def _push(self) -> None:
        status = self.status()
        for listener in list(self._listeners):
            try:
                listener(status)
            except Exception:  # noqa: BLE001
                _LOGGER.debug("Status listener failed", exc_info=True)

    def _set_state(self, state: str, message: str | None = None) -> None:
        self._state = state
        if message is not None:
            self._message = message
        self._push()

    # ----------------------------------------------------------------- helpers

    async def _call(
        self, domain: str, service: str, data: dict[str, Any], blocking: bool = False
    ) -> None:
        try:
            await self.hass.services.async_call(
                domain, service, data, blocking=blocking
            )
        except asyncio.CancelledError:
            raise
        except Exception as err:  # noqa: BLE001
            _LOGGER.warning("Service %s.%s failed: %s", domain, service, err)

    async def _set_mute(self, muted: bool) -> None:
        """Mute or unmute the speaker, remembering that the mute is ours to undo."""
        if not self._speaker:
            return
        self._muted = muted
        await self._call(
            "media_player",
            "volume_mute",
            {"entity_id": self._speaker, "is_volume_muted": muted},
        )

    async def _unmute_if_muted(self) -> None:
        """Never leave the speaker muted when a run ends early."""
        if getattr(self, "_muted", False):
            await self._set_mute(False)

    async def _pause_then_unmute(self) -> None:
        """Pause the speaker, wait for that, then undo our mute.

        Unmuting first could let a moment of the muted song be heard before
        the pause lands.
        """
        if self._speaker:
            try:
                async with asyncio.timeout(PAUSE_TIMEOUT):
                    await self._call(
                        "media_player",
                        "media_pause",
                        {"entity_id": self._speaker},
                        blocking=True,
                    )
            except TimeoutError:
                _LOGGER.warning("Speaker %s did not confirm the pause", self._speaker)
        await self._unmute_if_muted()

    def _spawn(self, coro: Awaitable[None], name: str) -> asyncio.Task:
        task = self.hass.async_create_background_task(coro, f"limelight {name}")
        self._bg.add(task)
        task.add_done_callback(self._bg.discard)
        return task

    async def _cancel_task(self, task: asyncio.Task | None) -> None:
        if task is None or task.done():
            return
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError, Exception):
            await task

    async def _cancel_bg(self) -> None:
        for task in list(self._bg):
            await self._cancel_task(task)
        self._bg.clear()

    async def _cancel_run(self, unmute: bool = True) -> None:
        task = self._task
        self._task = None
        await self._cancel_task(task)
        await self._cancel_bg()
        if unmute:
            await self._unmute_if_muted()

    def _speaker_snapshot(self, entity_id: str) -> dict[str, Any]:
        state = self.hass.states.get(entity_id)
        attrs = state.attributes if state is not None else {}
        return {
            "content_id": attrs.get("media_content_id"),
            "title": attrs.get("media_title"),
            "updated_at": attrs.get("media_position_updated_at"),
        }

    async def _play_and_wait_fresh(
        self, entity_id: str, uri: str, timeout: float
    ) -> bool:
        """Call play_media, then wait for evidence that the NEW song is playing.

        An old "playing" state does not count. Evidence is "playing" plus one of:
        a changed media_content_id or media_title, a newer
        media_position_updated_at, or a state_changed event after the call.
        If the speaker has stayed "playing" for FRESH_FALLBACK seconds with no
        such sign, proceed anyway (some players report nothing).
        """
        loop = self.hass.loop
        before = self._speaker_snapshot(entity_id)
        event_seen = False

        @callback
        def _changed(ev: Event) -> None:
            nonlocal event_seen
            new = ev.data.get("new_state")
            if new is not None and new.state == "playing":
                event_seen = True

        unsub = async_track_state_change_event(self.hass, [entity_id], _changed)
        try:
            call_mono = loop.time()
            call_wall = dt_util.utcnow()
            await self._call(
                "media_player",
                "play_media",
                {
                    "entity_id": entity_id,
                    "media_content_id": uri,
                    "media_content_type": "music",
                },
            )
            deadline = call_mono + timeout
            playing_since: float | None = None
            nudges = 0
            next_nudge = call_mono + PLAY_NUDGE_AFTER
            while True:
                now = loop.time()
                state = self.hass.states.get(entity_id)
                if state is not None and state.state == "playing":
                    if playing_since is None:
                        playing_since = call_mono
                    after = self._speaker_snapshot(entity_id)
                    updated = after["updated_at"]
                    newer = False
                    try:
                        newer = updated is not None and updated > call_wall
                    except TypeError:
                        newer = False
                    if (
                        after["content_id"] != before["content_id"]
                        or after["title"] != before["title"]
                        or newer
                        or event_seen
                    ):
                        return True
                    if now - playing_since >= FRESH_FALLBACK:
                        return True
                else:
                    playing_since = None
                    if next_nudge <= now < deadline:
                        # Sonos sometimes loads the song and then sits paused,
                        # mostly when restarted seconds after a stop. Press play;
                        # if that does not help, ask for the song again.
                        nudges += 1
                        next_nudge = now + PLAY_NUDGE_EVERY
                        _LOGGER.warning(
                            "Speaker %s has not started playing; retry %s",
                            entity_id,
                            nudges,
                        )
                        if nudges % 2:
                            await self._call(
                                "media_player", "media_play", {"entity_id": entity_id}
                            )
                        else:
                            await self._call(
                                "media_player",
                                "play_media",
                                {
                                    "entity_id": entity_id,
                                    "media_content_id": uri,
                                    "media_content_type": "music",
                                },
                            )
                if now >= deadline:
                    return False
                await asyncio.sleep(min(FRESH_POLL, max(deadline - now, 0.001)))
        finally:
            unsub()

    # ------------------------------------------------------------------- start

    async def async_start(
        self, show_id: str, rehearsal: bool = False, from_t: float = 0.0
    ) -> dict[str, Any]:
        compiled = self.storage.get_compiled(show_id)
        if not compiled:
            raise EngineError("This show has not been saved yet. Save it and try again.")
        if not compiled.get("segments"):
            raise EngineError("This show has no songs.")
        if not compiled.get("speaker"):
            raise EngineError("Pick a speaker for this show first.")

        await self._cancel_run()  # one show at a time

        self._compiled = compiled
        self._speaker = compiled["speaker"]
        self._show_id = show_id
        self._rehearsal = bool(rehearsal)
        self.nudge_ms = 0
        self._final_t = None
        self._message = ""
        self._seg = None
        self._segment_index = 0
        self._lock = PositionLock()
        self._fallback_s = None
        self._local_start = 0.0

        segments = compiled["segments"]
        from_t = max(float(from_t or 0.0), 0.0)
        start_idx = len(segments) - 1
        for i, seg in enumerate(segments):
            if from_t < float(seg["showStart"]) + float(seg["dur"]):
                start_idx = i
                break
        local = min(max(from_t - float(segments[start_idx]["showStart"]), 0.0),
                    float(segments[start_idx]["dur"]))

        warning = None
        if not rehearsal and self.storage.get_choice(show_id) is None:
            warning = "Nothing is sealed yet. The reveal will use the rehearsal color."

        self._set_state("starting", "")
        self._task = self.hass.async_create_background_task(
            self._run(compiled, start_idx, local), "limelight show"
        )
        result: dict[str, Any] = {"ok": True}
        if warning:
            result["warning"] = warning
        return result

    # --------------------------------------------------------------------- run

    async def _run(self, compiled: dict[str, Any], start_idx: int, local: float) -> None:
        ticker = self.hass.async_create_background_task(
            self._ticker(), "limelight status"
        )
        try:
            await self._prepare(compiled)
            await self._screen_before_show(compiled, start_idx, local)
            segments = compiled["segments"]
            for idx in range(start_idx, len(segments)):
                first = idx == start_idx
                await self._play_segment(
                    compiled, idx, segments[idx], local if first else 0.0, first
                )
            await self._finish(compiled)
        except asyncio.CancelledError:
            raise
        except _ShowFailure as err:
            await self._fail(str(err))
        except Exception as err:  # noqa: BLE001 - nothing may escape the task
            _LOGGER.exception("Limelight show crashed")
            await self._fail(f"Something went wrong: {type(err).__name__}")
        finally:
            ticker.cancel()

    async def _ticker(self) -> None:
        try:
            while True:
                await asyncio.sleep(STATUS_INTERVAL)
                if self._state in ACTIVE_STATES:
                    self._push()
        except asyncio.CancelledError:
            raise

    async def _prepare(self, compiled: dict[str, Any]) -> None:
        lights = list(compiled.get("lights") or [])
        if not self._snapshot_taken:
            try:
                await self.hass.services.async_call(
                    "scene",
                    "create",
                    {"scene_id": SNAPSHOT_SCENE_ID, "snapshot_entities": lights},
                    blocking=True,
                )
                self._snapshot_taken = True
            except asyncio.CancelledError:
                raise
            except Exception as err:  # noqa: BLE001
                _LOGGER.warning("Could not snapshot the room: %s", err)
        volume = compiled.get("volume")
        if volume is not None:
            await self._call(
                "media_player",
                "volume_set",
                {"entity_id": self._speaker, "volume_level": float(volume)},
            )
        state = self.hass.states.get(self._speaker) if self._speaker else None
        if state is not None and state.attributes.get("is_volume_muted"):
            await self._set_mute(False)  # a muted speaker would give a silent show

    # ------------------------------------------------------------------ screen

    async def _screen_before_show(
        self, compiled: dict[str, Any], start_idx: int, local: float
    ) -> None:
        """The TV part of a start: the intro video (from the very beginning only), then dark."""
        screen = compiled.get("screen") or {}
        player = screen.get("player")
        if not player:
            return
        if start_idx == 0 and local <= 0 and screen.get("intro"):
            await self._play_intro(player, screen)
        if screen.get("dark"):
            try:
                await self.tv.async_play(player, ASSET_URI_PREFIX + "black", loop=True)
            except AudioError as err:
                _LOGGER.warning("Could not make the TV dark: %s", err)

    async def _play_intro(self, player: str, screen: dict[str, Any]) -> None:
        """Play the intro video once and wait for it to end. Never fails the show."""
        self._set_state("intro", "")
        try:
            item = await self.tv.async_play(player, screen["intro"], loop=False)
        except AudioError as err:
            self._message = str(err)
            _LOGGER.warning("Intro video skipped: %s", err)
            return
        try:
            if not await async_wait(item.started, INTRO_START_TIMEOUT):
                self._message = "The TV did not start the intro video, so the show went on without it."
                await self.tv.async_off(player)
                return
            limit = float(screen.get("introSecs") or 0) or INTRO_MAX
            await async_wait(item.ended, limit + INTRO_GRACE)
        except asyncio.CancelledError:
            # stopped during the intro: its sound comes from the TV, so close the video
            with contextlib.suppress(Exception):
                await self.tv.async_off(player)
            raise

    async def _apply_gap_look(self, compiled: dict[str, Any], seg: dict[str, Any]) -> None:
        if seg.get("gapLook") != "blackout":
            return
        by_domain: dict[str, list[str]] = {}
        for entity in compiled.get("lights") or []:
            by_domain.setdefault(_domain_of(entity), []).append(entity)
        for domain, entities in by_domain.items():
            data: dict[str, Any] = {"entity_id": entities}
            if domain == "light":
                data["transition"] = 0
            await self._call(domain, "turn_off", data)

    async def _play_segment(
        self,
        compiled: dict[str, Any],
        idx: int,
        seg: dict[str, Any],
        local_start: float,
        first: bool,
    ) -> None:
        speaker = self._speaker
        assert speaker is not None
        loop = self.hass.loop
        self._seg = seg
        self._segment_index = idx
        self._lock = PositionLock()
        self._fallback_s = None
        self._local_start = local_start

        if first:
            self._set_state("starting")
        else:
            await self._apply_gap_look(compiled, seg)
            self._set_state("jumping")

        try:
            # A song kept on Home Assistant becomes a link the speaker can fetch.
            uri = await async_resolve_uri(self.hass, seg["uri"])
        except AudioError as err:
            raise _ShowFailure(str(err)) from err

        start_pos = float(seg["in"]) + local_start
        mid_song = start_pos >= 0.5
        if mid_song:
            await self._set_mute(True)
        if not await self._play_and_wait_fresh(speaker, uri, SPEAKER_TIMEOUT):
            # It was asked to play several times: stop it starting later on its own.
            await self._pause_then_unmute()
            raise _ShowFailure("The speaker did not start playing.")
        # Old observations must not leak into the new lock.
        self._lock = PositionLock()

        source = await self.source_factory(self.hass, speaker)
        if mid_song:
            await self._call(
                "media_player",
                "media_seek",
                {"entity_id": speaker, "seek_position": start_pos},
            )
            await self._wait_for_position(source, start_pos)
            await self._set_mute(False)
        # Until the lock has a sample, assume the song is exactly at start_pos now.
        self._fallback_s = loop.time() - start_pos
        self._played_at = loop.time()
        poll_task = self._spawn(self._poll_loop(source), "position poll")
        try:
            self._set_state("running")
            await self._play_cues(compiled, seg, local_start)
            # Wait for the end of the segment.
            while True:
                t0 = self._segment_t0()
                remaining = (t0 + float(seg["dur"]) - loop.time()) if t0 is not None else 0
                if remaining <= 0:
                    break
                await asyncio.sleep(min(remaining, SCHED_STEP))
        finally:
            await self._cancel_task(poll_task)

    async def _wait_for_position(self, source: PositionSource, start_pos: float) -> None:
        """After a seek, wait until the speaker reports it has reached the target."""
        deadline = self.hass.loop.time() + SEEK_TIMEOUT
        target = int(start_pos)
        while self.hass.loop.time() < deadline:
            try:
                sample = await source.sample()
            except Exception:  # noqa: BLE001
                sample = None
            if sample is not None and sample[2] >= target - 0.5:
                return
            await asyncio.sleep(SEEK_POLL)

    async def _poll_loop(self, source: PositionSource) -> None:
        loop = self.hass.loop
        started = loop.time()
        resolution = float(getattr(source, "resolution", 1.0))
        while True:
            try:
                sample = await source.sample()
                if sample is not None:
                    before, after, position = sample
                    self._lock.add(before, after, position, resolution)
                    resolution = float(getattr(source, "resolution", resolution))
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001
                _LOGGER.debug("Position poll failed", exc_info=True)
            await asyncio.sleep(
                poll_interval(loop.time() - started, FAST_WINDOW, FAST_POLL, SLOW_POLL)
            )

    # -------------------------------------------------------------------- cues

    def _offset_s(self) -> float:
        offset = float((self._compiled or {}).get("musicOffsetMs") or 0)
        return (offset + self.nudge_ms) / 1000.0

    async def _play_cues(
        self, compiled: dict[str, Any], seg: dict[str, Any], local_start: float
    ) -> None:
        loop = self.hass.loop
        cues = sorted(seg.get("cues") or [], key=lambda c: float(c["t"]))
        fired_reveals: list[dict[str, Any]] = []
        resend: dict[str, asyncio.Task | None] = {"task": None}

        async def fire(cue: dict[str, Any]) -> None:
            await self._fire_cue(cue)
            if self._resendable(cue):
                fired_reveals.append(cue)
                if resend["task"] is None:
                    resend["task"] = self._spawn(
                        self._resend_reveals(fired_reveals), "reveal resend"
                    )

        index = 0
        if local_start > 0:
            # Catch up: the latest earlier cue for each entity fires at once.
            latest: dict[str, dict[str, Any]] = {}
            while index < len(cues) and float(cues[index]["t"]) < local_start:
                cue = cues[index]
                if cue.get("marker"):
                    # Markers run things once; starting later skips the ones before.
                    index += 1
                    continue
                keys = list(cue.get("entity_ids") or [])
                rev = cue.get("reveal") or {}
                if rev.get("kind") == "pair":
                    keys += [rev.get("a"), rev.get("b")]
                for key in keys:
                    if key:
                        latest[key] = cue
                index += 1
            seen: set[int] = set()
            for cue in cues[:index]:
                if id(cue) in seen:
                    continue
                if any(latest.get(k) is cue for k in self._cue_keys(cue)):
                    seen.add(id(cue))
                    await fire(cue)

        while index < len(cues):
            cue = cues[index]
            t0 = self._segment_t0()
            if t0 is None:
                await asyncio.sleep(SCHED_STEP)
                continue
            offset = self._offset_s()
            delay = t0 + float(cue["t"]) + offset - loop.time()
            if self._uncertain() and float(cue["t"]) + offset > 0.05:
                # The estimate is still a guess: keep polling, do not fire on it.
                await asyncio.sleep(SCHED_STEP)
            elif delay <= 0:
                await fire(cue)
                index += 1
                await asyncio.sleep(0)
            else:
                await asyncio.sleep(min(delay, SCHED_STEP))

    def _uncertain(self) -> bool:
        """True while the lock is too wide to schedule from, and not yet timed out."""
        width = self._lock.width()
        if width is not None and width < UNCERTAIN_WIDTH:
            return False
        return self.hass.loop.time() - self._played_at < UNCERTAIN_MAX

    @staticmethod
    def _resendable(cue: dict[str, Any]) -> bool:
        """Color reveals are re-sent for a while; a reveal marker runs once (a re-run
        would restart the user's pattern)."""
        reveal = cue.get("reveal")
        return bool(reveal) and reveal.get("kind") != "pick"

    @staticmethod
    def _cue_keys(cue: dict[str, Any]) -> list[str]:
        keys = list(cue.get("entity_ids") or [])
        rev = cue.get("reveal") or {}
        if rev.get("kind") == "pair":
            keys += [rev.get("a"), rev.get("b")]
        return [k for k in keys if k]

    async def _resend_reveals(self, fired: list[dict[str, Any]]) -> None:
        count = max(1, int(RESEND_DURATION / RESEND_INTERVAL + 1e-6))
        for _ in range(count):
            await asyncio.sleep(RESEND_INTERVAL)
            for cue in list(fired):
                await self._fire_cue(cue)

    def _reveal_color(self) -> str:
        """Hex color for reveal cues. Notes in the status never name the choice."""
        reveal = (self._compiled or {}).get("reveal") or {}
        rehearsal_color = reveal.get("rehearsalColor") or "#FFD060"
        if self._rehearsal:
            self._message = "Rehearsal: showing the rehearsal color."
            return rehearsal_color
        choice = self.storage.get_choice(self._show_id or "")
        if choice is None:
            self._message = "Nothing sealed: showing the rehearsal color."
            return rehearsal_color
        return (reveal.get(choice) or {}).get("color") or rehearsal_color

    def _sealed_choice(self) -> str | None:
        if self._rehearsal:
            return None
        return self.storage.get_choice(self._show_id or "")

    async def _fire_cue(self, cue: dict[str, Any]) -> None:
        try:
            reveal = cue.get("reveal")
            if reveal and reveal.get("kind") == "pick":
                await self._fire_pick(reveal)
                return
            service = str(cue["service"])
            domain, name = service.split(".", 1)
            data = dict(cue.get("data") or {})
            if not reveal:
                await self._call(
                    domain, name, {"entity_id": list(cue.get("entity_ids") or []), **data}
                )
                return
            kind = reveal.get("kind")
            if kind == "pair":
                await self._fire_pair(reveal, name)
                return
            color = self._reveal_color()
            data["rgb_color"] = _hex_to_rgb(color)
            await self._call(
                domain, name, {"entity_id": list(cue.get("entity_ids") or []), **data}
            )
            self._push()
        except asyncio.CancelledError:
            raise
        except Exception:  # noqa: BLE001
            _LOGGER.warning("Could not fire a cue", exc_info=True)

    async def _fire_pick(self, reveal: dict[str, Any]) -> None:
        """A reveal marker: run the pick for the sealed answer, or the rehearsal pick.

        Nothing here may name or log which pick ran.
        """
        choice = self._sealed_choice()
        if self._rehearsal:
            self._message = "Rehearsal: the reveal marker used its rehearsal choice."
        elif choice is None:
            self._message = "Nothing sealed: the reveal marker used its rehearsal choice."
        call = reveal.get(choice) if choice in ("a", "b") else reveal.get("rehearsal")
        if call:
            service = str(call.get("service") or "")
            if "." in service:
                domain, name = service.split(".", 1)
                data = {**(call.get("data") or {}), "entity_id": list(call.get("entity_ids") or [])}
                try:
                    await self.hass.services.async_call(domain, name, data, blocking=False)
                except asyncio.CancelledError:
                    raise
                except Exception:  # noqa: BLE001 - the error text could name the pick
                    _LOGGER.warning("The reveal marker could not run its choice")
        self._push()

    async def _fire_pair(self, reveal: dict[str, Any], on_service: str) -> None:
        a, b = reveal.get("a"), reveal.get("b")
        if self._rehearsal:
            self._message = "Rehearsal: both colors on."
        choice = self._sealed_choice()
        if not self._rehearsal and choice is None:
            self._message = "Nothing sealed: both colors on."
        on, off = [], []
        for key, entity in (("a", a), ("b", b)):
            if not entity:
                continue
            (on if choice in (None, key) else off).append(entity)
        for entities, service in ((on, on_service), (off, "turn_off")):
            by_domain: dict[str, list[str]] = {}
            for entity in entities:
                by_domain.setdefault(_domain_of(entity), []).append(entity)
            for domain, ids in by_domain.items():
                await self._call(domain, service, {"entity_id": ids})
        self._push()

    # ------------------------------------------------------------ finish / fail

    async def _finish(self, compiled: dict[str, Any]) -> None:
        segments = compiled["segments"]
        last = segments[-1]
        speaker = self._speaker
        state = self.hass.states.get(speaker) if speaker else None
        duration = state.attributes.get("media_duration") if state else None
        try:
            if duration is not None and float(duration) > float(last["out"]) + 1:
                await self._call("media_player", "media_pause", {"entity_id": speaker})
        except (TypeError, ValueError):
            pass
        self._final_t = float(compiled.get("duration") or (last["showStart"] + last["dur"]))
        self._set_state("finished")

    async def _restore_lights(self, transition: float = 1) -> None:
        if not self._snapshot_taken:
            return
        self._snapshot_taken = False
        await self._call(
            "scene",
            "turn_on",
            {"entity_id": SNAPSHOT_SCENE_ENTITY, "transition": transition},
        )

    async def _fail(self, message: str) -> None:
        _LOGGER.warning("Limelight show stopped: %s", message)
        await self._unmute_if_muted()
        try:
            await self._restore_lights()
        except Exception:  # noqa: BLE001
            _LOGGER.debug("Restore after error failed", exc_info=True)
        self._set_state("error", message)

    # ------------------------------------------------------------ public control

    async def async_stop(self, house_lights: bool = True) -> None:
        was_idle = self._state == "idle"
        await self._cancel_run(unmute=False)
        if was_idle:
            await self._unmute_if_muted()
        else:
            await self._pause_then_unmute()
        if house_lights:
            await self._restore_lights()
        self._final_t = None
        self._seg = None
        self._lock = PositionLock()
        self._fallback_s = None
        self._set_state("idle", "")

    async def async_reveal_now(self) -> None:
        if self._state not in ACTIVE_STATES or not self._compiled:
            return
        compiled = self._compiled
        await self._cancel_run()
        reveals: list[tuple[float, dict[str, Any]]] = []
        for seg in compiled.get("segments") or []:
            for cue in seg.get("cues") or []:
                if cue.get("reveal"):
                    reveals.append((float(seg["showStart"]) + float(cue["t"]), cue))
        reveals.sort(key=lambda item: item[0])
        fired: list[dict[str, Any]] = []
        for _, cue in reveals:
            await self._fire_cue(cue)
            if self._resendable(cue):
                fired.append(cue)
        if fired:
            self._spawn(self._resend_reveals(fired), "reveal resend")
        self._final_t = float(compiled.get("duration") or 0)
        self._set_state("finished", self._message or "Reveal sent.")

    def nudge(self, delta_ms: float) -> int:
        value = self.nudge_ms + int(round(delta_ms))
        self.nudge_ms = max(-NUDGE_LIMIT_MS, min(NUDGE_LIMIT_MS, value))
        self._push()
        return self.nudge_ms

    async def async_shutdown(self) -> None:
        await self._cancel_run()
        await self.tv.async_shutdown()
        self._listeners.clear()
        self._state = "idle"
