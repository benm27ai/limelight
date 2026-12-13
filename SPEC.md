# Limelight 0.6.1 technical contracts

Read `PLAN.md` first for what Limelight is. This file is the contract every module codes against. If your brief and this file disagree, this file wins; if this file is silent, make the simplest choice and note it in your final report.

## 1. Repository layout

```
limelight-ha/
  PLAN.md  SPEC.md  README.md  hacs.json
  custom_components/limelight/
    __init__.py  manifest.json  const.py  config_flow.py
    storage.py  history.py  websocket_api.py  engine.py  sync.py  keeper.py  audio.py  screen.py  hls.py
    services.yaml  strings.json  translations/en.json
    frontend/                      served at /limelight_static/
      media/black.mp4              built-in 10 minute black video (the dark TV during a show)
      media/black/                 the same, cut into pieces for a repeating playlist (base.m3u8, seg000.ts...)
      package.json                 {"type":"module","private":true}
      limelight-panel.js           custom element <limelight-panel>, the HA panel entry
      index.html                   demo harness: mounts the app with the mock adapter
      core/                        pure logic, no DOM. Unit-tested in Node.
        model.js  time.js          (already written: read them)
        color.js  effects.js  render.js  compile.js
        analyze.js  roughcut.js
        markers.js                 Home Assistant markers: picks, their calls, warnings
        transfer.js                show files: download and import
      app/                         DOM code
        ui.js  styles.js  store.js  hass-api.js  mock-hass.js  demo-data.js
        version.js                 VERSION (equal to const.py and manifest.json), ENGINE_VERSION, and the top bar's version note
        audio.js  main.js
        views/ shows.js song.js lights.js roughcut.js studio.js timeline.js
               inspector.js stage.js finale.js rehearse.js remote.js
      test/                        node:test files, *.test.js
  tests/                           pytest for the integration
```

## 2. Ground rules

Frontend

- Plain ES modules. No build step, no npm dependencies, no TypeScript, no frameworks. Use JSDoc for types.
- Must run in current Chrome and Safari (iOS 17 and later).
- `core/` modules are pure: no `window`, `document`, timers or `Math.random()` at call time. Anything random takes a seed and must give the same output for the same input.
- `app/` code lives inside a shadow root. Never use `document.querySelector` for app elements. Use the root element you are given. Listeners you add on `window` or `document` must be removed in `destroy()`.
- Units: time is seconds as a float, in show time unless the name says otherwise. Colors are `#RRGGBB` strings, or the literal `$reveal`. Brightness is 0 to 1.
- Unit tests: `node --test custom_components/limelight/frontend/test/` from the repo root. Use `node:test` and `node:assert/strict`.
- User-facing words: plain, short, sentence case. Say "light", not "fixture" or "entity". Say "song", not "segment". No emoji.

Backend

- Python 3.13, Home Assistant 2024.7 or later APIs. Async throughout. Blocking calls go through `hass.async_add_executor_job`.
- Tests use `pytest-homeassistant-custom-component`. A virtualenv with it installed is at `/home/claude/ha-venv` (`/home/claude/ha-venv/bin/pytest`). If it is missing or broken, say so in your report rather than skipping tests silently.

Everyone

- Only create or edit files your brief assigns to you. If you need a change in someone else's file, do not make it: describe it in your final report.
- Do not create git commits.
- Final report: files written, how you tested, what does not work or is unfinished, and any contract you had to bend. Be exact about what you did not verify.

## 3. Data model

Defined in `frontend/core/model.js` (source of truth; read it). Summary:

```
Show {
  schema: 1, id, name, rev, updatedAt,
  speaker: string|null          media_player entity id (Sonos)
  volume: number|null           0..1, set when the show starts; null leaves it alone
  musicOffsetMs: number         positive = lights fire later
  palette: string[]             hex colors
  reveal: { a:{name,color}, b:{name,color}, rehearsalColor }
  stage: { photo: string|null } JPEG data URL, at most 1280 px wide
  fixtures: Fixture[]  groups: Group[]  segments: Segment[]  tracks: Track[]  markers: Marker[]  looks: Look[]
  screen: { player: entity|null, videos: [{key, label, duration}], waiting: key|null, intro: key|null, dark: boolean }   see 3.4
}
Fixture { id, name, kind:'rgb'|'white'|'switch'|'pair', entity, entityA, entityB,
          speed:'fast'|'steady'|'slow', leadMs, pin:{x,y}|null }     pin is 0..1 of the stage box
Group   { id, name, fixtureIds[] }
Segment { id, title, artist, uri, playFile, fileKey, fileLabel, trackDuration, in, out, bpm,
          beatOffset, beatsPerBar, sections:[{t,name}], peaks:number[], peaksPerSec,
          gapLook:'blackout'|'hold' }
Track   { id, target:{type:'fixture'|'group', id}, clips: Clip[] }
Clip    { id, start, dur, effect, color, color2, brightness, brightness2, every, spread, fadeOut, name? }   spread: rainbow only; fadeOut: beats, default 0
Look    { id, name, effect, color, color2, brightness, brightness2, every, spread?, fadeOut? }
Marker  { id, t, kind:'run'|'reveal', name, run: Pick|null, a: Pick|null, b: Pick|null, rehearsal: Pick|null }
Pick    { entity, effect? }   a scene, script or automation; or a light plus one of its effects
        | { video }           a TV video: a key from screen.videos, 'black', or 'off' (close the cast player)
```

- A segment plays track time `[in, out)` of its song. Show time is the segments laid end to end with no gaps. `sections[].t`, `beatOffset` and `peaks` are in track time and cover the whole song. `peaks[i]` is the loudness (0..1) of the slice starting at `i / peaksPerSec` seconds.
- `gapLook` says what the lights do during the jump into that segment. It is ignored for the first segment.
- `playFile` (default false) makes the speaker play the user's own file instead of the Spotify link. `fileKey` is the name of that file as stored on Home Assistant ('' if none) and `fileLabel` its original name. `model.segmentUri(seg)` returns what the speaker is asked to play: `limelight-file:<fileKey>` when `playFile` and `fileKey` are both set, otherwise `uri`. The compiler puts that value in the compiled segment's `uri`. Shows saved before 0.2.0 lack these fields and play from Spotify.
- Fixture kinds: `rgb` takes color and brightness. `white` takes brightness only. `switch` is on when brightness is 0.05 or more. `pair` is two on/off devices: `entityA` shows reveal color a, `entityB` shows reveal color b.
- Clips on one track never overlap. Editors must enforce that.
- `markers` (default `[]`): points in show time that run something the user made in Home Assistant. See 3.3.

### 3.1 Effects

| effect | Meaning |
| --- | --- |
| `hold` | `color` at `brightness` for the whole clip. |
| `fade` | From (`color`, `brightness`) at the start to (`color2`, `brightness2`) at the end, linear. |
| `pulse` | On each pulse time, jump to (`color`, `brightness`), then decay to `brightness2` over 80% of the pulse interval. Pulse times are the song's beats every `every` beats (see `time.beatTimesInRange`). |
| `twinkle` | `color`. At each step (every `every` beats) each fixture moves to a new pseudo-random brightness between `brightness2` and `brightness`, taking one step to get there. Fixtures in a group get different values. |
| `chase` | At each step (every `every` beats) the lit position advances. On a group: fixture `step % n` shows (`color`, `brightness`), the rest show (`color2`, `brightness2`). On a single fixture: it alternates between the two. |
| `rainbow` | Once round the color wheel every `every` beats (at the tempo of the song where the clip starts; `model.RAINBOW_EVERY` = 16 is the default), fully saturated, at `brightness`, starting from the hue of `color` (`$reveal` counts as red). With `spread` on a group, fixture i of n starts `360 * i / n` degrees further round. Commands: the color at the clip start at once, then one command per step heading for the color due at the next step, with a transition that long, so the light glides. Steps are at least 0.5 s (and the speed class's minimum) apart, at most 12 per trip; if fewer than 3 fit, the trip is lengthened to 3 steps and `degraded` says so. White lights and plugs just stay on (compile and the inspector warn). |
| `blackout` | Off. With `fadeOut` (beats, at the tempo where the clip starts) the light fades from whatever it showed to dark over that long, capped at the clip's length: one off command with that transition (a part that starts later sends the remaining time). |
| `reveal` | The sealed color at `brightness`. In the editor it shows as `reveal.rehearsalColor` unless a preview color is chosen. |

`color` or `color2` may also be `$reveal` on any effect, with the same meaning.

### 3.2 Which clip wins

A fixture can be covered by its own track and by group tracks. At any time the active clip for a fixture is the one from the most specific track (`model.trackSpecificity`, lower wins). On a tie the track later in `show.tracks` wins. A fixture with no active clip is off.

### 3.3 Home Assistant markers

- A `run` marker runs its `run` pick at time `t`. A `reveal` marker runs `a` or `b`, whichever matches the sealed answer; in rehearsals, and when nothing is sealed, it runs `rehearsal` (or nothing if that is null). The editor never learns which ran.
- A pick's call (`markers.pickCall`): `scene.*` -> `scene.turn_on`; `script.*` -> `script.turn_on`; `automation.*` -> `automation.trigger`; `light.*` with `effect` -> `light.turn_on` with `{effect}`. Anything else, or a light without an effect, is no call.
- Markers have no lead and are not part of `compiled.lights`, so the room snapshot and gap blackouts leave the things they change alone.
- A marker runs once. Starting the show later skips markers before the start point. A reveal marker is not re-sent (a re-run would restart the user's pattern), and "Reveal now" runs it too.
- Warnings (`markers.markerWarnings`): a marker with nothing to run; a reveal marker missing a pick for either answer; a pick Home Assistant does not have (error); a marker after the end of the show; a light the marker changes (the light of an effect pick, or a scene's members from its `entity_id` attribute) that still has clips at or after the marker; for reveal markers, such a light that also has a color reveal clip.
- Home Assistant itself records each call in its logbook, and logs a warning naming a scene that does not exist. So the reveal's pick appears there only once it has run, as long as its entity exists.

### 3.4 The TV (`show.screen`)

- `player` is the TV's Chromecast-type media player (an LG TV's built-in cast works; an Apple TV refuses videos from Home Assistant). `videos` are files stored on Home Assistant like song files (5.7), with the label and length the browser read. `newScreen()` gives `{player: null, videos: [], waiting: null, intro: null, dark: true}`; `migrate` fills it in.
- Waiting: `waiting` loops on the TV when asked (TV page, or Showtime's Waiting screen button).
- Intro: on a start from the very beginning, `intro` plays once on the TV (its sound goes through the TV's speaker), and the song starts when it ends. A start from later in the show skips it.
- Dark: with `dark`, the built-in black video loops on the TV from the start of the show (after the intro).
- Reveal: a marker (usually a Reveal marker) with TV picks plays the answer video; the TV keeps looping it until something else is played or it is closed.

## 4. Core module APIs

`core/model.js` and `core/time.js` exist. Read them and use them. The rest:

### core/color.js

```js
hexToRgb(hex) -> [r,g,b]            // 0..255 ints
rgbToHex([r,g,b]) -> '#RRGGBB'
mixHex(a, b, k) -> '#RRGGBB'        // linear RGB mix, k 0..1
scaleHex(hex, k) -> '#RRGGBB'       // multiply toward black, k 0..1
resolveColor(color, show, revealColor) -> '#RRGGBB'
    // '$reveal' -> revealColor ?? show.reveal.rehearsalColor; else color
pairChannels(hex, show) -> {a:boolean, b:boolean}
    // for 'pair' fixtures: which plug(s) should be on to show this color.
    // nearer to reveal.a.color -> a only; nearer to reveal.b.color -> b only;
    // if neither is within RGB distance 140, both on.
```

### core/effects.js

```js
/**
 * ctx = { show, fixtureId, fixtureIndex, fixtureCount, speed, revealColor }
 * fixtureIndex / fixtureCount: position of this fixture within the clip's track target.
 */
sample(clip, t, ctx) -> { on:boolean, color:'#RRGGBB', brightness:number }
    // State of one fixture at show time t (clip.start <= t < clip.start + clip.dur).
    // Smooth: includes fades and pulse decay as a function of t.

commands(clip, t0, t1, ctx) -> Command[]
    // Commands to send for this fixture for the part of the clip inside [t0, t1).
    // Command = { t, on, color, brightness, transition, reveal }
    //   color is '#RRGGBB' or '$reveal'; transition in seconds; reveal is true when
    //   the color must be swapped for the sealed color at run time.
    // The first command is at t0 and sets the state the fixture should have at t0.
    // Must respect ctx.speed: never emit two commands closer than SPEEDS[speed].minInterval.
    //   If an effect cannot be done at that speed, degrade it (pulse on a slow light
    //   becomes a hold at the average brightness) and still return valid commands.

degraded(clip, ctx) -> string|null
    // Plain-language warning if the effect is degraded for ctx.speed, else null.
    // Example: "Pulse is too fast for a slow light. It will hold instead."
```

`sample` and `commands` must agree: playing the commands on an ideal light gives the states `sample` reports, within the limits of the speed class.

### core/render.js

```js
activeClipsAt(show, t) -> Map<fixtureId, {clip, track, fixtureIndex, fixtureCount}>
stateAt(show, t, opts) -> Map<fixtureId, {on, color, brightness}>
    // fade-outs included: after a clip with fadeOut ends (and nothing follows), its last state dims linearly to off;
    // during a Blackout's fade, the state just before the Blackout dims linearly to off
    // opts = { revealColor?: '#RRGGBB' }. Fixtures with no clip: {on:false, color:'#000000', brightness:0}
resolveTimeline(show, fixtureId) -> Interval[]
    // Non-overlapping, time-ordered intervals for one fixture after section 3.2:
    // { t0, t1, clip, track, fixtureIndex, fixtureCount }
```

### core/compile.js

```js
compile(show) -> Compiled

Compiled {
  schema: 1, showId, rev, duration,
  speaker, volume, musicOffsetMs,
  reveal: { a:{color}, b:{color}, rehearsalColor },
  lights: string[]                 every entity id the show drives
  screen: { player, intro: 'limelight-file:<key>'|null, introSecs: number|null, dark: boolean } | null   (null without a TV)
  segments: [ { id, uri, in, out, showStart, dur, gapLook, cues: Cue[] } ],
  health: {
    perSecond: number[]            commands per show second (index = floor(show time))
    peak: number, peakAt: number   busiest second and when
    warnings: [ { level:'warn'|'error', fixtureId, t, message } ]
  }
}

Cue {
  t: number                seconds from the start of its segment, lead already subtracted, never below 0
  service: 'light.turn_on' | 'light.turn_off' | 'switch.turn_on' | 'switch.turn_off'
           | a marker's service ('scene.turn_on', 'script.turn_on', 'automation.trigger') | '' for a reveal pick
  entity_ids: string[]
  data: object             service data without entity_id, e.g. {rgb_color:[r,g,b], brightness:204, transition:0.3}
  reveal?: { kind:'rgb' } | { kind:'pair', a: entityId, b: entityId }
         | { kind:'pick', a: Call|null, b: Call|null, rehearsal: Call|null }   Call = {service, entity_ids, data}
  marker?: true            the cue comes from a Home Assistant marker
}
```

Rules:

1. For each fixture take `resolveTimeline`, then `effects.commands` for each interval.
2. Where an interval ends and the next does not start within 0.05 s, add an off command with transition 0.3, or the ending clip's `fadeOut` in seconds (`effects.fadeOutSeconds`, at the tempo where it ends) if it has one. A Blackout's `fadeOut` is its fade to dark, not used here.
3. Turn commands into cues by fixture kind:
   - `rgb`: on -> `light.turn_on` with `rgb_color`, `brightness` (1..255), `transition`. off -> `light.turn_off` with `transition`.
   - `white`: same without `rgb_color`.
   - `switch`: `switch.turn_on` / `switch.turn_off` if the entity id starts with `switch.`, otherwise `light.turn_on` / `light.turn_off` with no data.
   - `pair`: one cue per plug, on or off per `color.pairChannels`. Use the `switch.` or `light.` service by entity id prefix.
   - A command with `reveal: true`: for `rgb`, emit the cue without `rgb_color` and with `reveal: {kind:'rgb'}`. For `pair`, emit ONE cue with `service` of the turn_on kind, `entity_ids: []` and `reveal: {kind:'pair', a, b}`; the engine turns on the right plug and turns the other off. For `white` and `switch`, a plain on cue.
4. Subtract the fixture's `leadMs` from each cue time. Clamp at the segment start.
5. Cues at the same time (within 5 ms) with the same service, data and reveal are merged into one cue with several `entity_ids`.
6. Split cues by segment. `Cue.t` is relative to the segment's start. A clip that crosses a jump is cut at the jump; the next segment starts by re-sending the state the fixture should have.
7. Markers become cues in the segment playing at their time (the last segment when exactly at the end; after the end they are dropped): a run marker as its pick's call, a reveal marker as one cue with `service: ''`, `entity_ids: []` and `reveal: {kind:'pick', ...}` (dropped if all three picks are empty). Both carry `marker: true`, have no lead, are never merged with light cues, and each segment's cues stay sorted by `t`.
8. `health.perSecond` counts one per entity per cue. Collect `effects.degraded` warnings, a warning for any second above 10 commands, and an error for a fixture with no entity.

`compile` must never throw on a valid `Show`. On an empty show it returns empty segments.

### core/markers.js

```js
pickCall(pick, show?) -> {service, entity_ids, data} | null   // a TV pick: limelight.screen on show.screen.player with {video}
pickValue(pick) -> string        parsePickValue(value) -> Pick|null      // '<entity>' or '<entity>|<effect>'
pickLabel(pick, states, show?) -> string
pickOptions(states, show?) -> [{label, options:[{value, label}]}]     // On the TV (with a show), Scenes, Scripts, Automations, Light effects
videoLabel(video, show) -> string     TV_BUILTINS = {black, off}
lightEffects(entityState) -> string[]                                 // effect_list without "off"
markerName(marker, states, show?) -> string
pickTouches(pick, states) -> entityId[]
markerWarnings(show, states|null) -> [{level, fixtureId:null, markerId, t, message}]
```

### core/transfer.js

```js
showFile(show, {appVersion, exportedAt}) -> {format:'limelight-show', formatVersion:1, app, appVersion, exportedAt, show}
showFileName(show, dateIso?) -> '<name> <yyyy-mm-dd>.limelight.json'
readShowFile(text, {newId}) -> Show    // migrated, new id, rev 0, name + ' (imported)'; a bare show document also works
                                       // throws Error with a plain message for anything else or a newer formatVersion
```

The Shows screen: each show has Open, Earlier versions, Download (a show file), Duplicate and Delete. The header has Import (a show file becomes a new show, never replacing one). Earlier versions lists "Now" and the kept versions with counts; Restore saves that version over the show with `keepVersion`, and each version can be downloaded. Below the shows, Recently deleted offers Bring back (the newest kept version is saved under the same id). Imports, restores and bring-backs are compiled in the editor before saving.

### core/analyze.js

```js
analyzeSamples(samples: Float32Array, sampleRate) -> { duration, peaks, peaksPerSec: 10, bpm, beatOffset, confidence, sections }
    // The one call the UI makes after decoding a file (mono samples). Uses the functions below.
peaksFromSamples(samples: Float32Array, sampleRate, peaksPerSec = 10) -> number[]   // 0..1, normalised
onsetEnvelope(samples: Float32Array, sampleRate, envRate = 100) -> Float32Array     // energy rise per frame, for tempo
estimateTempo(envelope, envRate) -> { bpm:number, beatOffset:number, confidence:number }
    // bpm folded into 70..160; beatOffset in seconds, the first strong beat; confidence 0..1
findSections(peaks, peaksPerSec, bpm, beatOffset) -> [{t, name}]
    // 4 to 9 sections on bar boundaries, named from energy: Intro, Verse, Build, Drop, Breakdown, Outro
energyAt(peaks, peaksPerSec, t0, t1) -> number     // mean 0..1
tapTempo(tapTimesSec: number[]) -> { bpm:number, beatOffset:number } | null   // needs 4 taps or more
synthPeaks(durationSec, bpm, seed, peaksPerSec = 10) -> number[]              // fake song for demos and tests
synthSamples(durationSec, bpm, beatOffset, seed, sampleRate = 8000) -> Float32Array   // click track with dynamics, for tests
```

### core/roughcut.js

```js
TEMPLATES = [ {id:'reveal', name:'The reveal', blurb}, {id:'party',...}, {id:'slowbuild',...}, {id:'blank',...} ]
generate(show, templateId) -> Track[]
    // Builds tracks and clips for the whole show from its sections, beat grid and fixtures.
    // Does not mutate show. Clips are snapped to bars and never overlap within a track.
describe(show, templateId) -> [{ t0, t1, name, energy:0..1, colors:string[], text }]
    // One row per section, for the rough cut screen. Colors may include '$reveal'.
```

`reveal` template: starts dim and warm, teases reveal colors a and b on different fixtures, builds, goes fully dark for the last 4 bars before the final section, then the final section is a `reveal` clip on the fixture named like "tree" (case-insensitive match on the name; else the first fixture), and `reveal` clips on the rest starting 2 bars later. Slow fixtures only get `hold` and `fade`.

## 5. Backend contracts

Domain `limelight`. Single config entry, no options. On setup it registers the static path `/limelight_static` -> `frontend/` (no cache headers), the panel (`panel_custom`, web component `limelight-panel`, url path `limelight`, title "Limelight", icon `mdi:spotlight-beam`, `module_url` `/limelight_static/limelight-panel.js?v=<version>`, `embed_iframe` false, `require_admin` false), the WebSocket commands, the services and the keeper view.

### 5.1 Storage

- `limelight.shows` (Store): `{ shows: { <id>: { show, compiled } } }`. The backend treats `show` as opaque JSON apart from `id`, `name`, `rev`, `updatedAt`.
- `limelight.sealed` (Store, private): `{ answers: { <showId>: { choice:'a'|'b', sealedAt } }, tokens: { <token>: { showId, createdAt, used } } }`.
- `limelight.history` (Store, `history.py`, written 10 s after a change and when Limelight unloads): `{ shows: { <showId>: { name, deletedAt: string|null, versions: [{ rev, savedAt, name, show }] } }, photos: { <key>: dataURL } }`.
  - Each save puts the version it replaces into `versions` when that version was saved at least 5 minutes after the newest one kept, or always when the save has `keep_version` (a restore). At most 40 per show, oldest dropped. A stage photo is stored once in `photos` and versions hold `limelight-photo:<key>`.
  - Deleting a show keeps its current version, sets `deletedAt`, and keeps its sealed answer (its keeper links stop working). Saving a show with that id clears `deletedAt`. 30 days after deletion the history entry and the sealed answer are removed (checked at load).
  - Show documents never contain the sealed answer, so nothing in the history is secret.

### 5.2 WebSocket commands

All require an authenticated user. `type` values:

| type | payload | result |
| --- | --- | --- |
| `limelight/shows/list` | | `[{id,name,rev,updatedAt}]` |
| `limelight/shows/get` | `show_id` | the show document |
| `limelight/shows/save` | `show`, `compiled` (may be null: keeps the stored cue list), `base_rev` (the rev this window last loaded or saved; required once the show exists), `keep_version` (optional bool, see 5.1) | `{rev}`. Backend sets `rev = stored rev + 1` and `updatedAt`. Refused, with nothing written, if the show exists and `base_rev` is missing (error `outdated_editor`: a page from an older Limelight) or differs from the stored rev (error `conflict`: saved from another window since). |
| `limelight/shows/delete` | `show_id` | `{}` (the show stays restorable for 30 days, see 5.1) |
| `limelight/history/list` | `show_id` | `[{rev, savedAt, name, songs, lights, clips, markers}]`, kept versions newest first (not the current one) |
| `limelight/history/get` | `show_id`, `rev` | the show document of that version; error `not_found` |
| `limelight/history/deleted` | | `[{id, name, deletedAt, versions}]`: deleted shows that can be brought back |
| `limelight/engine/start` | `show_id`, `rehearsal` (bool), `from_t` (optional show seconds, default 0) | `{ok:true, warning?:string}` |
| `limelight/engine/stop` | `house_lights` (bool) | `{}` |
| `limelight/engine/reveal_now` | | `{}` |
| `limelight/engine/nudge` | `delta_ms` | `{nudge_ms}` |
| `limelight/engine/status` | | `Status` |
| `limelight/engine/subscribe` | | subscription; each event is a `Status` |
| `limelight/keeper/create` | `show_id` | `{path}` e.g. `/api/limelight/keeper/<token>` |
| `limelight/keeper/status` | `show_id` | `{sealed:boolean, sealedAt:string|null, hasLink:boolean}` |
| `limelight/keeper/set` | `show_id`, `choice` | `{}` |
| `limelight/keeper/clear` | `show_id` | `{}` |
| `limelight/audio/url` | `key` | `{url}` the link a speaker uses to play a stored song file; error `not_found` if the file is missing or Home Assistant has no local address |

No command ever returns the sealed choice.

```
Status {
  state: 'idle'|'intro'|'starting'|'running'|'jumping'|'finished'|'error'   intro: the intro video is playing on the TV
  show_id: string|null, rehearsal: boolean
  segment_index: number
  t: number            show seconds at the moment `ts`
  ts: number           server unix time (seconds, float) when t was sampled
  lock: { quality:'none'|'coarse'|'tight', width_ms: number }
  nudge_ms: number
  message: string
}
```

The engine pushes a `Status` on every state change and once a second while running.

### 5.3 Services

`limelight.start` (`show_id`, `rehearsal` default false), `limelight.stop` (`house_lights` default true), `limelight.reveal_now`, `limelight.nudge` (`delta_ms`), `limelight.screen` (`entity_id`: the TV's media players, `video`: a stored video key, `black` or `off`, `loop` default true). `limelight.screen` plays through the engine's TV controller (`screen.py`): `media_player.play_media` with the video's local address and its content type; `off` is `media_player.turn_off`. A looped video plays as a repeating playlist (below) when it can: the cast player sees one 8-hour video, so it never shows its progress bar between rounds. Otherwise, and as a fallback after 8 hours, a looped video is played again each time the player goes from playing to idle (not if it keeps ending within 3 s, 3 times running). A player that goes off or unavailable has been taken over and is left alone. Videos played once (the intro) are sent as the file itself.

Repeating playlists (`hls.py`): when a video is uploaded, ffmpeg (if Home Assistant has it) copies it, without re-encoding, into 6-second pieces in `<config>/limelight_audio/<key>.hls/` (`base.m3u8`, `seg000.ts`...); this also happens the first time it is looped if missing. A video may say where its loop starts with the MP4 comment `limelight-loop-from=<seconds>` (the answer videos play their 6 s reveal once). `GET /api/limelight/loop/<key or black>.m3u8` (no login) lists the pieces before the loop start once, then the rest over and over for 8 hours, with `#EXT-X-DISCONTINUITY` between rounds; `GET /api/limelight/hls/<key or black>/segNNN.ts` (no login) serves a piece. Both answer with `Access-Control-Allow-Origin: *`, which cast players need for playlists.

### 5.4 Engine behaviour

Start:

0. TV (with `compiled.screen`): after step 3, on a start from the very beginning with an `intro`, state `intro`: play it once on the TV, wait up to 20 s for it to start (else say so in `message`, close it and go on), then until it ends (or `introSecs` + 15 s). Stopping during the intro closes it on the TV. Then, with `dark`, loop the built-in black video. Then the songs.
1. Load `compiled` for the show. Refuse if missing.
2. Snapshot `compiled.lights` with `scene.create` (`scene_id: limelight_before_show`, `snapshot_entities`).
3. If `volume` is set, `media_player.volume_set`.
4. For each segment in order:
   - If not the first: apply `gapLook` (`blackout` turns every light in `compiled.lights` off with transition 0; `hold` does nothing). State `jumping`.
   - `media_player.play_media` on the speaker with `media_content_id: uri`, `media_content_type: 'music'`. If `in >= 0.5`: mute first, wait for state `playing`, `media_player.media_seek` to `in`, unmute. Wait up to 15 s for `playing`, else pause the speaker (it was asked to play several times and could still start late), undo the engine's mute, state `error`, restore lights.
   - If the speaker is not `playing` 2 s after `play_media`, the engine calls `media_player.media_play`, and every 3 s after that alternates between sending `play_media` again and `media_play` (Sonos sometimes loads a song and sits paused when restarted seconds after a stop).
   - A mute set by the engine is always undone when a run is stopped, fails or is replaced. When the speaker is also being paused (stop, or a song that never started), the engine waits for the pause to finish (at most 3 s) before unmuting, so no moment of the muted song is heard. A speaker found muted at the start of a show is unmuted.
   - Lock (5.5), then play the segment's cues. A cue fires at `t0 + cue.t + (musicOffsetMs + nudge_ms) / 1000` where `t0` is the moment the song position equals `in`.
   - When segment time reaches `dur`, move on.
5. After the last segment: state `finished`. If the speaker's reported `media_duration` is more than 1 s longer than the segment's `out`, call `media_player.media_pause` so the rest of the song does not play. Lights hold their last state.

Reveal cues: color = sealed choice's color; in rehearsal, or when nothing is sealed, `rehearsalColor` (and set `message` to say so). For `{kind:'pair'}`: turn on plug a or b and turn the other off; in rehearsal turn both on. After the first reveal cue fires, resend every reveal cue of that segment every 2 s for 10 s. `{kind:'pick'}`: call `a` or `b` for the sealed choice; in rehearsal or when nothing is sealed, `rehearsal` (none if null), and set `message` to say so. A pick is never re-sent, never named in `message`, and a failed call is logged without the error text (it could name the pick).

`reveal_now`: stop scheduling, fire every reveal cue in the show immediately (reveal picks included, once), state `finished`. Music keeps playing.

`stop`: cancel, `media_pause` (unless already idle) and wait for it, then undo the engine's mute; if `house_lights`, `scene.turn_on` `scene.limelight_before_show` with transition 1. State `idle`.

`from_t`: start inside the show: pick the segment containing `from_t`, seek to `in + local`, skip cues before it except that the most recent cue per entity before `from_t` is fired at once. Marker cues before `from_t` are skipped.

Only one show runs at a time. Starting while running stops the current one first.

### 5.5 Position lock (`sync.py`)

```python
class PositionLock:               # pure, no Home Assistant imports
    def add(self, before: float, after: float, position: int) -> None
        # A poll sent at `before` and answered at `after` (monotonic seconds) reported a whole-second position.
        # True position p satisfies position <= p < position + 1 at some instant in [before, after].
        # So song start s satisfies  before - position - 1 < s <= after - position.
    def estimate(self) -> float | None      # midpoint of the current interval
    def width(self) -> float | None         # interval width in seconds
    def reset(self) -> None
    # If a new observation does not overlap the interval (seek, stall), reset and start from it.

class PositionSource(Protocol):
    async def sample(self) -> tuple[float, float, int] | None

SocoSource(hass, entity_id)     # polls the speaker directly through the SoCo object of the Sonos entity
StateSource(hass, entity_id)    # falls back to media_position / media_position_updated_at
async def make_source(hass, entity_id) -> PositionSource
```

Polling: every 0.12 s (with a little jitter) for the first 6 s of a segment, then every 1 s. `quality` is `tight` when width is under 0.08 s, else `coarse`; `none` before the first sample. The engine uses the latest estimate each time it schedules a cue. The engine takes a `source_factory` argument so tests can inject a fake source.

Getting the SoCo object is best effort and must never raise: try the media_player entity object (`hass.data["media_player"].get_entity(entity_id)`, attributes `soco` or `speaker.soco`); if that fails use `StateSource`.

### 5.7 Song files (`audio.py`)

Song and video files live in `<config>/limelight_audio/`, named `<secrets.token_urlsafe(24)>.<ext>` with ext one of mp3, m4a, aac, wav, flac, ogg, opus (songs) or mp4, m4v, mov, webm (videos). The random name is the only key. `async_video_url` turns `limelight-file:<key>` or `limelight-asset:black` (the built-in `frontend/media/black.mp4`) into a local address a TV can fetch.

- `POST /api/limelight/audio?name=<original file name>[&replace=<old key>]`, login required, raw file bytes as the body (streamed, 300 MB limit). Returns `{key, size}`. A file type outside the list is 400. `replace` deletes that earlier file after the new one is stored.
- `GET` or `HEAD /api/limelight/audio/{key}`, no login because speakers cannot log in. Serves the file with its audio content type and answers byte-range requests (speakers use them to seek). A key that does not match the name pattern, or has no file, is 404.
- A compiled segment `uri` of `limelight-file:<key>` is turned into `<local Home Assistant address>/api/limelight/audio/<key>` by the engine just before `play_media`, using `get_url` with internal addresses only. A missing file or missing local address stops the show with a message that says what to do.

### 5.6 Keeper view

`/api/limelight/keeper/{token}`, no authentication, GET and POST.

- GET with a valid unused token: a small self-contained HTML page (dark, works on a phone) with the show name, two large buttons labelled with `reveal.a.name` and `reveal.b.name`, and a confirm step. No external resources.
- POST `choice=a|b`: store the answer, mark the token used, show "Sealed. You can close this page."
- Invalid or used token: 404 with a short friendly page. Never reveals whether a show exists or what was chosen.
- Tokens come from `secrets.token_urlsafe(24)`. Creating a new link for a show invalidates its earlier unused links.

## 6. Frontend app contracts

### 6.1 Adapter (`app/hass-api.js`, `app/mock-hass.js`)

Both export a factory returning the same interface:

```js
api = {
  mode: 'ha' | 'demo',
  getStates() -> { [entity_id]: { state, attributes } }
  onStates(cb) -> unsubscribe                 // throttled to 2 per second
  callService(domain, service, data) -> Promise      // data may include entity_id
  listShows() -> Promise<[{id,name,rev,updatedAt}]>
  getShow(id) -> Promise<Show>
  saveShow(show, compiled, baseRev?, {keepVersion}?) -> Promise<{rev}>   rejects {code:'conflict'|'outdated_editor'} (see 5.2)
  historyList(showId) -> Promise<[{rev, savedAt, name, songs, lights, clips, markers}]>
  historyGet(showId, rev) -> Promise<Show>
  historyDeleted() -> Promise<[{id, name, deletedAt, versions}]>
  deleteShow(id) -> Promise
  engineStart({showId, rehearsal, fromT}) -> Promise<{ok, warning?}>
  engineStop({houseLights}) -> Promise
  engineRevealNow() -> Promise
  engineNudge(deltaMs) -> Promise<{nudge_ms}>
  engineStatus() -> Promise<Status>
  onEngineStatus(cb) -> unsubscribe
  keeperCreate(showId) -> Promise<{url}>      // absolute URL built from the HA external or current origin
  keeperStatus(showId) -> Promise<{sealed, sealedAt, hasLink}>
  keeperSet(showId, choice) -> Promise
  keeperClear(showId) -> Promise
}
```

`saveShow(show, compiled, baseRev)`: the editor tracks the rev Home Assistant last reported for the open show (set on open, updated after each save; not `show.rev`, because undo restores older copies) and sends it as `baseRev`; new shows send none. On `conflict` or `outdated_editor` the editor pauses saving and asks: load the saved show, or keep its own version as a separate copy (`<name> (my copy)`). Escape keeps the copy, so nothing is lost either way. The demo adapter refuses the same way.

`createHaApi()` returns the api plus `setHass(hass)`; the panel element calls it whenever Home Assistant hands it a new `hass` object. It uses `hass.callWS`, `hass.callService`, `hass.connection.subscribeMessage`, `hass.states`.

`createMockApi()` keeps shows in `localStorage` (wrapped in try/catch, falling back to memory), provides about ten fake lights and one fake Sonos speaker in `getStates()`, and simulates the engine: `engineStart` runs a clock, emits `Status` every 250 ms, and applies cues to its fake light states so screens that read `getStates()` see them change.

### 6.2 Store (`app/store.js`)

```js
store = createStore()
store.get() -> State
store.set(patch)                       // shallow merge, notifies with the changed keys
store.update(fn, {label, undo = true}) // fn(draftShow) mutates a deep copy of state.show; pushes undo; sets dirty
store.undo()  store.redo()  store.canUndo()  store.canRedo()
store.subscribe(fn, keys?) -> unsubscribe     // fn(state, changedKeys:Set). keys filters which changes call fn.

State {
  route: { view }            'shows'|'song'|'lights'|'roughcut'|'studio'|'finale'|'rehearse'|'remote'
  shows: [{id,name,rev,updatedAt}]
  show: Show|null
  dirty: boolean, saving: boolean, savedAt: number|null
  sel: { clipIds: string[], trackId: string|null, markerId: string|null }   a marker and clips are never selected together
  t: number                  playhead, show seconds
  playing: 'stopped'|'preview'|'live'
  zoom: number               px per second, 2..60, default 6
  snap: 'off'|'beat'|'bar'
  revealPreview: 'sealed'|'a'|'b'
  engine: Status
}
```

`t` changes up to 60 times a second during playback. Subscribe to `['t']` only where you redraw cheaply.

### 6.3 View contract

```js
export const meta = { id: 'studio', title: 'Edit' };
export const styles = `/* css for this view, classes prefixed ll-<view>- */`;
export function mount(root, ctx) { /* build DOM under root */ return { destroy() {} }; }

ctx = {
  store, api,
  navigate(viewId),
  toast(message, kind = 'info'),          // kind: 'info'|'ok'|'warn'|'error'
  confirm(message, okLabel = 'OK') -> Promise<boolean>,
  transport,                               // preview playback, see 6.4
  revealColor() -> '#RRGGBB'               // color to show for $reveal given state.revealPreview
}
```

A view owns everything under `root` and re-renders itself from store subscriptions. `main.js` calls `destroy()` before switching views.

### 6.4 Transport (`app/audio.js`)

```js
transport = createTransport(store)
transport.play()            // preview playback from state.t; sets playing:'preview'; advances state.t every frame
transport.pause()
transport.seek(t)
transport.toggle()
transport.loadFile(segmentId, file) -> Promise<{samples: Float32Array, sampleRate, duration}>
    // decodes the audio, keeps it for preview playback, stores the file in IndexedDB keyed by show and segment
transport.hasAudio(segmentId) -> boolean
transport.getFile(segmentId) -> Blob|null   // the loaded file itself, for sending to Home Assistant
transport.restore(show) -> Promise          // reload stored files for a show
transport.setClick(on)                      // metronome click on beats when a song has no audio (default on)
transport.destroy()
```

During preview, songs with a loaded file play their real audio from the right position. The playhead runs on the wall clock and glides toward the song's own clock (`<audio>.currentTime`, which browsers update coarsely; Safari guesses ahead between updates and corrects). It holds until that clock first moves, then aims at the median of the last second of readings, running at most 6% faster or slower (25% when more than 0.3 s off), so it never jumps or steps back. Only a gap over 1 s (a long stall) makes it jump to the sound. Others get a click on each beat. At a jump the transport moves straight to the next song. When `state.playing` is `'live'`, the transport does not play audio: `main.js` sets `state.t` from engine status instead.

### 6.5 UI kit (`app/ui.js`, `app/styles.js`)

```js
h(tag, props, ...children) -> HTMLElement
    // props: { class, style (string or object), dataset, on<Event>: fn, attrs:{...}, ...direct properties }
    // children: nodes, strings, numbers, arrays, null/false ignored
icon(name, size = 18) -> SVGElement     // names: play, pause, stop, plus, trash, copy, undo, redo, lock, unlock, music,
                                        // speaker, mic, camera, check, alert, info, link, bolt, chevronDown, chevronLeft,
                                        // chevronRight, zoomIn, zoomOut, sun, grip, close, image, upload, target, clock
clear(el)   // remove all children
field(label, control, hint?) -> HTMLElement     // label + control + optional hint, wired with for/id
segmented(options:[{value,label}], value, onChange) -> HTMLElement
swatch(color, {size, selected, label, onClick}) -> HTMLElement    // '$reveal' draws a striped violet swatch with a lock
colorPicker(value, palette, onChange, {allowReveal}) -> HTMLElement   // palette swatches + native <input type=color>
slider(value, {min,max,step}, onInput) -> HTMLElement
```

Base classes in `styles.js` (all views use these): `ll-btn` (+ `ll-btn--primary`, `ll-btn--ghost`, `ll-btn--danger`, `ll-btn--icon`), `ll-card`, `ll-chip` (+ `--fast`, `--steady`, `--slow`, `--warn`, `--sealed`), `ll-input`, `ll-select`, `ll-label`, `ll-hint`, `ll-row`, `ll-col`, `ll-grid`, `ll-h1`, `ll-h2`, `ll-mono`, `ll-muted`, `ll-empty`, `ll-seg` (segmented control), `ll-swatch`, `ll-note` (+ `--ok`, `--warn`, `--sealed`).

### 6.7 Shared components and extra ctx helpers (phase 2)

```js
// app/views/stage.js  (not a routed view: a component other views embed)
createStage(root, ctx, opts) -> { destroy(), redraw() }
opts = {
  editable?: boolean,                       // pins can be dragged
  onPinMove?: (fixtureId, {x, y}) => void,  // x, y are 0..1 of the stage box
  onStageClick?: ({x, y}) => void,          // click on empty stage (used to place a light)
  onPinClick?: (fixtureId) => void,
  getStates?: () => Map<fixtureId, {on, color, brightness}>,   // default: render.stateAt(show, state.t, {revealColor: ctx.revealColor()})
  labels?: boolean,                         // draw light names (default true)
  minHeight?: number                        // px, default 280
}
// Draws show.stage.photo (or a plain dark room backdrop) and a soft glow at each fixture's pin.
// Subscribes to the store itself and redraws on show, t and revealPreview changes.

// app/views/timeline.js   createTimeline(root, ctx) -> { destroy() }
// app/views/inspector.js  createInspector(root, ctx) -> { destroy() }
// The timeline's first row is "Home Assistant": one flag per marker. Double-click the row (or its + button,
// at the playhead) to add a marker; drag to move (snaps like clips); Delete removes; arrow keys nudge.
// With a marker selected the inspector edits its name, kind, picks (each with "Try it now", which
// calls the pick at once through api.callService) and time, and lists its warnings.
// Rehearse and the studio's health chip add markers.markerWarnings(show, api.getStates()) to the compiled warnings.

// Dragging a saved look onto the timeline uses HTML drag and drop with
// dataTransfer type 'application/x-limelight-look' and the look id as data.

// Extra ctx helpers (provided by main.js; call them with optional chaining):
ctx.saveNow() -> Promise            // save immediately if there are unsaved changes
ctx.showOnLights(t) -> Promise      // send the state of the show at time t to the real lights once
ctx.compiled() -> Compiled          // compile(state.show), cached per show revision
ctx.openShow(docOrId, view)  ctx.closeShow()     // used by the shows screen
```

### 6.8 Version note

The right end of the top bar shows the version of the editor files the page loaded, `v<VERSION>` from `app/version.js`. It knows three things:

- the page's `VERSION` and `ENGINE_VERSION` (the last version that changed anything Home Assistant only loads at startup: the Python files, `services.yaml`, strings, or `manifest.json` apart from its version),
- the version Home Assistant started with, which `limelight-panel.js` reads from its own `?v=` and passes as `mountApp(root, {api, serverVersion})` (null in the demo),
- the installed files, from importing `app/version.js?check=<time>` (a new URL, so not cached) when the app mounts and whenever the page becomes visible again.

It turns amber and says "restart Home Assistant" when the newest known `ENGINE_VERSION` is above the version Home Assistant started with, and "refresh page" when the installed files, or Home Assistant, are newer than the page. Otherwise it stays grey, so an editor-only update needs no restart. The tooltip says it in full.

`tests/test_version.py` checks that `const.py`, `manifest.json` and `app/version.js` agree, and fails when engine files change without `ENGINE_VERSION` (and `tests/fixtures/engine_fingerprint.json`) moving to the new version.

### 6.9 TV page (`views/screen.js`) and Showtime's TV buttons

TV page (after Lights): pick the TV from the media players (not the show's speaker), with test buttons for black and closing; then four steps side by side: the waiting video (with Show it now), the intro video, Dark or Leave it during the show, and the reveal (set with a marker on the Timeline); then the videos as thumbnails (uploaded with `api.uploadAudio`, length read by a `<video>` element), each with Play on the TV and Remove (clearing it from waiting or intro). All TV buttons call `api.callService('limelight', 'screen', {entity_id, video})`. Showtime shows Waiting screen and TV video off buttons before and after a show when the show has a TV.

### 6.6 Look and feel

A pro editing app with the ease of an Apple app (redesign, 0.7.0). A black frame holds a side rail and one rounded panel; inside it, cards and grouped lists like Apple's Settings. Colors are judged against black, so the interface stays neutral: white for the main button and the playhead, one soft lime accent for where you are and the sealed lock, and the show's own colors on the timeline.

```
--ll-frame: #09090A;     outer frame, behind the rail and the panel
--ll-bg: #161618;        the panel (page background)
--ll-panel: #1F1F22;     cards, grouped lists, the Timeline's side panel
--ll-raised: #2C2C30;    controls and secondary buttons     --ll-raised-2: #3A3A3F;
--ll-line: #2C2C30;      separators     --ll-line-strong: #3A3A3F;
--ll-text: #F5F5F7;      --ll-text-2: #AEAEB2;      --ll-text-3: #8E8E93;
--ll-primary: #F5F5F7;   main buttons (white), playhead, selected clip    --ll-on-primary: #0B0B0C;
--ll-accent: #E6F39C;    current step on the rail, switches, Start, sealed lock    --ll-on-accent: #0B0B0C;
--ll-select: #5A5A5F;    the chosen segment of a segmented control
--ll-ok: #7EE0A1;  --ll-warn: #FFC64A;  --ll-bad: #FF9F8F;  --ll-sealed: #E6F39C;
--ll-font: -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Inter', system-ui, sans-serif;
--ll-display: -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Inter', system-ui, sans-serif;
--ll-mono: ui-monospace, 'SF Mono', Menlo, monospace;
radius: 20px the panel, 14px cards and groups, 10px controls, 9px clips.  Controls are at least 38px tall, 44px on Showtime.
```

Page titles are large (34px, weight 700) with a one-line grey lead under them. Section labels are small capitals above a card or group (`.ll-section-title`), with an optional grey note under it (`.ll-footnote`). Grouped rows (`.ll-group`, `.ll-group-row`) have a hairline between rows. Times use tabular figures; entity ids use the mono face. Layouts must work from 380 px wide (phone) to 1600 px: rows wrap, wide things scroll inside their own box, the page never scrolls sideways.

Shell: a side rail of steps with an icon and a small capitals label each, in three groups split by a thin line: Shows; Music, Lights, TV; Draft, Timeline, Reveal; Rehearse, Showtime. The view ids are unchanged (`song`, `lights`, `screen`, `roughcut`, `studio`, `finale`, `rehearse`, `remote`). The current step has a lime tile. Under 700 px the rail runs across the top and scrolls sideways. The panel's top bar has the saved state (a cloud icon), the show name (click to rename), undo, redo and the version badge.

Timeline (`studio`): on wide screens a side panel on the left shows the Looks library (the show's saved looks as picture tiles, with search; drag one onto a light, or click it to apply it to the selected clips) and the show colors. Selecting a clip or a marker swaps the library for that item's settings, with a Looks button to go back. On the right: the stage preview (with the moment, Show on the lights, and Reveal as Sealed / A / B floating on it), the transport bar (snap, play, time, section, bar and beat, zoom, health) and the timeline. Clips are soft solid pills in the light's color, dimmer when the light is dimmer, with the effect's icon and name; Reveal clips are always white with a lock, and Blackout clips near black. The selected clip has a white ring and white handles.
