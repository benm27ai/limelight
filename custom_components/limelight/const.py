"""Constants for Limelight."""

from __future__ import annotations

DOMAIN = "limelight"
VERSION = "0.6.1"

STATIC_URL = "/limelight_static"
PANEL_URL_PATH = "limelight"
PANEL_COMPONENT = "limelight-panel"
KEEPER_URL = "/api/limelight/keeper"
AUDIO_URL = "/api/limelight/audio"
AUDIO_DIR = "limelight_audio"  # folder inside the Home Assistant config folder
FILE_URI_PREFIX = "limelight-file:"  # compiled song address for a stored file
ASSET_URI_PREFIX = "limelight-asset:"  # a video that ships with Limelight (black)
ASSETS = {"black": "media/black.mp4"}  # name -> path under the frontend folder
ASSETS_HLS_DIR = "frontend/media"  # built-in looping videos, cut into pieces: <name>/seg000.ts...
LOOP_URL = "/api/limelight/loop"  # repeating playlists for the TV
HLS_URL = "/api/limelight/hls"  # their pieces

STORAGE_SHOWS = "limelight.shows"
STORAGE_SEALED = "limelight.sealed"
STORAGE_HISTORY = "limelight.history"
STORAGE_VERSION = 1

SNAPSHOT_SCENE_ID = "limelight_before_show"
SNAPSHOT_SCENE_ENTITY = f"scene.{SNAPSHOT_SCENE_ID}"

SERVICE_START = "start"
SERVICE_STOP = "stop"
SERVICE_REVEAL_NOW = "reveal_now"
SERVICE_NUDGE = "nudge"
SERVICE_SCREEN = "screen"
