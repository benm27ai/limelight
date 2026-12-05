# Limelight build plan (v1)

Limelight is a light show studio for Home Assistant: a visual, timeline-based editor for shows that run on your own lights, in time with music played from Spotify on Sonos.

This plan covers the first working version, **Limelight 0.1.0**.

## 1. What gets built

One Home Assistant custom integration, installed like any HACS integration. It has two halves.

**The editor** is a sidebar panel inside Home Assistant.

| Screen | What it does in 0.1.0 |
| --- | --- |
| Shows | Create, open, duplicate and delete shows. |
| Song | Setlist of one or more songs. Each song has a Spotify link, an in point and an out point. Drop in an audio file you own to get the sound wave, tempo, beat grid and sections. Tap tempo and manual tempo as fallbacks. |
| Stage | Pick lights from Home Assistant, set what each can do, group them, and pin them on a photo of the room. |
| Rough cut | Pick a story (The reveal, Party, Slow build, Blank) and Limelight drafts the whole timeline from the song's shape. |
| Edit | The studio. Room preview with glowing lights above a timeline with the sound wave, sections, beat grid and one track per light or group. Add, move, resize, duplicate and delete clips. Snap to beats. Undo and redo. Saved looks. Play a preview in the browser. |
| Finale | Seal the reveal color. A keeper link lets someone else pick pink or blue without you seeing it. |
| Rehearse | Show health (how many commands per second, warnings for effects a light can't keep up with), per-light timing, music offset, checklist, full rehearsal in gold. |
| Remote | Phone-sized showtime page: start, house lights, reveal now, nudge lights earlier or later. |

**The engine** runs inside Home Assistant, so the show keeps going if the phone or laptop goes to sleep.

- Starts each song on the Sonos, seeks to the in point, and locks the show clock to the speaker's position.
- Fires every light command at its scheduled moment, shifted earlier by each light's measured delay.
- Jumps between songs, covering each gap with a planned light moment.
- Swaps in the sealed color at the reveal, and resends it for 10 seconds in case a light misses its cue.
- Snapshots the room before the show and restores it for "House lights".
- Exposes services (`limelight.start`, `limelight.stop`, `limelight.reveal_now`) so a dashboard button or automation can run a show.

## 2. How it fits together

```
Editor (browser)                         Home Assistant
----------------                         --------------
show document  --compile-->  cue list --save over WebSocket-->  storage
preview engine (same logic)                                      engine --> light.turn_on / switch.turn_on
                                                                 engine --> media_player (Sonos + Spotify)
keeper page (no login, one-time link) -------------------------> sealed answer (never sent to the editor)
```

- The editor turns clips into a flat, time-sorted list of light commands (the "cue list"). The engine only plays cue lists. One compiler means the preview and the real show cannot disagree.
- The editor is plain JavaScript modules with no build step, so it is easy to read and change.
- The engine is native Python inside the integration, not pyscript, so it is not limited by the pyscript interpreter and it can be tested against a real Home Assistant core.

## 3. Decisions made for 0.1.0

| Topic | Decision | Why |
| --- | --- | --- |
| Sound wave | From an audio file you own, dropped into the editor. Analysed in the browser, never uploaded. | Spotify gives no wave or audio to apps. A file is reliable and works offline. |
| Music sync | The engine polls the Sonos position several times a second and narrows down the true start time. A "music offset" slider and live nudge buttons correct what is left. | Needs no microphone and runs on the server. |
| Light timing | Per-light delay set by a flash-against-a-click test, entered in milliseconds. | Simple and good enough to start. |
| Tree | A fixture can be one color light, or a pair of on/off plugs (one per reveal color). | Covers both color string lights and two plain strings on smart plugs. |
| Multi-song | Songs play in order with hard cuts. Cut points are whole seconds. | That is what Sonos allows. A single mixed file is the route to seamless blends. |
| Sealed answer | Stored in a private Home Assistant storage file. The editor is only told "sealed" or "not sealed". | Keeps it out of every screen. Someone with file access to the server could still read it. |

## 4. Not in 0.1.0

- Microphone "listen once" capture and microphone lock (the design in the mockups).
- Camera-based light timing.
- Floor plan mode for the stage.
- Hue Entertainment streaming for faster effects.
- Seamless blends between Spotify songs.

## 5. How the work is split

The lead model writes this plan, the contracts in `SPEC.md`, and the shared data model. Cheaper models do the building, in two parallel phases. Each agent owns its own files and codes against the contracts.

**Phase 1** (Sonnet, in parallel)

| Agent | Owns |
| --- | --- |
| Backend | The integration: storage, WebSocket API, services, engine, Sonos sync, keeper page, tests. |
| Show logic | Effects, preview state, compiler, show health, tests. |
| Song logic | Audio analysis (wave, tempo, beats, sections), rough cut templates, tests. |
| UI foundation | App shell, state store with undo, Home Assistant adapter, demo adapter, preview transport, styles. |

**Phase 2** (Sonnet for screens, Haiku for docs, in parallel)

| Agent | Owns |
| --- | --- |
| Studio | Timeline, inspector, looks, studio layout. |
| Stage | Room preview canvas, light setup, groups, photo and pins. |
| Song screens | Setlist, audio file import, tempo tools, rough cut screen. |
| Show screens | Finale, rehearse, remote. |
| Docs | README, install and first-run guide. |

**Phase 3** (lead model)

- Wire everything together and resolve mismatches.
- Run the JavaScript unit tests and the Home Assistant integration tests.
- Load the app in a headless browser, look at every screen, fix what is broken.
- Package the integration and publish a demo that runs without Home Assistant.

## 6. What cannot be tested here

This workspace has no access to your Home Assistant, Sonos or lights. Everything is tested against a simulated Home Assistant and fake devices. Expect a first-install debugging pass on:

1. Sonos position lock accuracy, the biggest unknown.
2. How quickly each real light answers.
3. The gap when jumping between Spotify songs.

## 7. First run on your side

1. Copy `custom_components/limelight` into Home Assistant and restart.
2. Add the Limelight integration from Settings.
3. Open Limelight in the sidebar, create a show, and add two or three lights.
4. Run a 20-second test show before building the real one.
