"""Speaker position lock.

``PositionLock`` is pure Python (no Home Assistant imports) so it can be unit
tested alone. The sources at the bottom import Home Assistant lazily and never
raise: if anything about the Sonos object goes wrong they fall back to the
media_player state attributes.
"""

from __future__ import annotations

import logging
import random
from typing import Any, Protocol

_LOGGER = logging.getLogger(__name__)

# Slack for floating point and clock jitter when deciding if two intervals overlap.
_EPS = 0.005


class PositionLock:
    """Narrows down the monotonic time at which the song position was zero.

    Every observation says: a poll sent at ``before`` and answered at ``after``
    reported ``position`` (resolution ``resolution`` seconds, 1.0 for Sonos).
    The true position p satisfies position <= p < position + resolution at some
    instant x in [before, after], so the song start s = x - p lies in
    ``(before - position - resolution, after - position]``. Observations are
    intersected. An observation that does not overlap the current interval
    (a seek or a stall) resets the lock to that observation alone.
    """

    def __init__(self) -> None:
        self._lo: float | None = None
        self._hi: float | None = None
        self.resets = 0

    def add(
        self,
        before: float,
        after: float,
        position: float,
        resolution: float = 1.0,
    ) -> None:
        new_lo = before - position - resolution
        new_hi = after - position
        if new_hi < new_lo:
            new_lo, new_hi = new_hi, new_lo
        if self._lo is None or self._hi is None:
            self._lo, self._hi = new_lo, new_hi
            return
        lo = max(self._lo, new_lo)
        hi = min(self._hi, new_hi)
        if lo > hi + _EPS:
            # Inconsistent: the speaker jumped or stalled. Start again.
            self.resets += 1
            self._lo, self._hi = new_lo, new_hi
            return
        if lo > hi:
            lo = hi = (lo + hi) / 2
        self._lo, self._hi = lo, hi

    def estimate(self) -> float | None:
        """Best guess of the monotonic time at which the song position was 0."""
        if self._lo is None or self._hi is None:
            return None
        return (self._lo + self._hi) / 2

    def width(self) -> float | None:
        if self._lo is None or self._hi is None:
            return None
        return self._hi - self._lo

    def reset(self) -> None:
        self._lo = None
        self._hi = None

    def quality(self) -> str:
        width = self.width()
        if width is None:
            return "none"
        return "tight" if width < 0.08 else "coarse"


class PositionSource(Protocol):
    """Anything that can say where the speaker is."""

    async def sample(self) -> tuple[float, float, float] | None:
        """Return (before, after, position) in monotonic seconds, or None."""


def parse_soco_position(value: Any) -> int | None:
    """Turn '0:01:23' into 83. Anything unusable gives None."""
    if not isinstance(value, str):
        return None
    parts = value.strip().split(":")
    try:
        nums = [float(p) for p in parts]
    except ValueError:
        return None
    if not 1 <= len(nums) <= 3:
        return None
    total = 0.0
    for n in nums:
        total = total * 60 + n
    return int(total)


def find_soco(hass: Any, entity_id: str) -> Any | None:
    """Best effort lookup of the SoCo object behind a Sonos media_player."""
    try:
        component = hass.data.get("media_player")
        entity = component.get_entity(entity_id) if component else None
        if entity is None:
            return None
        for obj in (entity, getattr(entity, "speaker", None)):
            soco = getattr(obj, "soco", None) if obj is not None else None
            if soco is not None and callable(getattr(soco, "get_current_track_info", None)):
                return soco
    except Exception:  # noqa: BLE001 - must never raise
        _LOGGER.debug("Could not get SoCo object for %s", entity_id, exc_info=True)
    return None


class StateSource:
    """Position from the media_player state attributes (about 0.2 s accuracy)."""

    resolution = 0.3

    def __init__(self, hass: Any, entity_id: str) -> None:
        self.hass = hass
        self.entity_id = entity_id

    async def sample(self) -> tuple[float, float, float] | None:
        try:
            from homeassistant.util import dt as dt_util

            state = self.hass.states.get(self.entity_id)
            if state is None or state.state != "playing":
                return None
            pos = state.attributes.get("media_position")
            updated = state.attributes.get("media_position_updated_at")
            if pos is None or updated is None:
                return None
            now_mono = self.hass.loop.time()
            age = (dt_util.utcnow() - updated).total_seconds()
            position = float(pos) + max(age, 0.0)
            # Report as a narrow observation centred on the extrapolated position.
            return (now_mono, now_mono, position - self.resolution / 2)
        except Exception:  # noqa: BLE001
            _LOGGER.debug("State position unavailable", exc_info=True)
            return None


class SocoSource:
    """Position polled straight from the speaker (whole seconds)."""

    resolution = 1.0
    MAX_FAILURES = 5

    def __init__(self, hass: Any, entity_id: str, soco: Any) -> None:
        self.hass = hass
        self.entity_id = entity_id
        self._soco = soco
        self._failures = 0
        self._fallback = StateSource(hass, entity_id)

    @property
    def using_fallback(self) -> bool:
        return self._failures >= self.MAX_FAILURES

    async def sample(self) -> tuple[float, float, float] | None:
        if self.using_fallback:
            self.resolution = self._fallback.resolution
            return await self._fallback.sample()
        try:
            before = self.hass.loop.time()
            info = await self.hass.async_add_executor_job(
                self._soco.get_current_track_info
            )
            after = self.hass.loop.time()
            position = parse_soco_position((info or {}).get("position"))
            if position is None:
                self._failures += 1
                return None
            self._failures = 0
            return (before, after, float(position))
        except Exception:  # noqa: BLE001
            self._failures += 1
            _LOGGER.debug("SoCo poll failed", exc_info=True)
            return None


async def make_source(hass: Any, entity_id: str) -> PositionSource:
    """Pick the best position source for a speaker. Never raises."""
    try:
        soco = find_soco(hass, entity_id)
        if soco is not None:
            return SocoSource(hass, entity_id, soco)
    except Exception:  # noqa: BLE001
        _LOGGER.debug("make_source fell back to state", exc_info=True)
    return StateSource(hass, entity_id)


def poll_interval(elapsed: float, fast_window: float, fast: float, slow: float) -> float:
    """Poll every ``fast`` (plus jitter) at first, then every ``slow`` seconds."""
    if elapsed < fast_window:
        return fast * (1 + random.random() * 0.2)
    return slow
