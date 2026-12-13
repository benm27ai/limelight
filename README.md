# Limelight

Limelight is a light show studio for Home Assistant. You build a show for your own lights in a timeline-based editor, then play it in time with a Spotify song on a Sonos speaker. It has two halves. The editor is a sidebar panel where you pick songs and lights and lay out effects on a timeline. The engine runs inside Home Assistant, so a show keeps going if the phone or laptop you built it on goes to sleep.

## Status

Limelight is version 0.7.0. The version shows in the top right corner of the editor. Most of it has been tested only against a simulated Home Assistant and fake devices. It is in its first debugging pass on a real Home Assistant, Sonos speaker and lights, so expect rough edges. Three things are most likely to need tuning:

- The Sonos position lock, which estimates where the song is. This is the largest unknown.
- Per-light delay, the "ms early" setting for each light.
- The gap when jumping between songs.

## Install

Manual install:

1. Copy the `custom_components/limelight` folder into the `custom_components` folder of your Home Assistant config folder.
2. Restart Home Assistant.
3. Go to Settings > Devices & services > Add integration, and choose Limelight.
4. Open Limelight in the sidebar.

HACS: once this repository is on GitHub, add it as a custom repository of type Integration, download Limelight, restart, and add the integration as above.

Updating: only updates that change the engine need a Home Assistant restart. After downloading an update, reload the editor page without the cache (in Safari: Option-Command-R). If the version in the top right corner turns amber, it says what is still needed: restart Home Assistant, or refresh the page.

## First run

1. **Shows.** Create a show, or open one you already have.
2. **Music.** Add a Spotify link, set the in and out points, and drop in an audio file you own. The file provides the sound wave, tempo and beat grid.
3. **Lights.** Pick the lights, say what each can do and how quickly it responds, group them, and optionally pin them on a room photo.
4. **TV.** Optionally pick your TV and add videos: a waiting screen, an intro, and one answer video for each answer.
5. **Draft.** Choose a story, such as The reveal or Party. Limelight drafts the timeline from the song's shape. Treat it as a starting point.
6. **Timeline.** Add, move and resize clips on a track per light or group. Drag a look from the Looks panel onto a light, or click a clip to change it in the same panel. Snap to beats, undo, and preview in the browser. Effects: Hold, Fade, Pulse, Twinkle, Chase, Rainbow (once round the colors every 1 to 16 bars, optionally spread across a group), Blackout and Reveal. Any clip can fade out when it ends, and a Blackout can fade to dark instead of cutting off.
   The Home Assistant row at the top of the timeline runs your own scenes, scripts, automations or light effects (such as Twinkly patterns) at a moment in the song. Double-click it to add a marker. A Reveal marker has one choice per answer and runs the one that matches the sealed answer, so the tree can reveal with a pattern you made.
7. **Reveal.** Seal the reveal color, and create a keeper link if someone else should choose it.
8. **Rehearse.** Check show health, set per-light timing and the music offset, and run a full rehearsal.
9. **Showtime.** Use it on your phone to start, reveal, restore the house lights, or nudge timing.

Before building the real show, run a 20-second test show with two or three lights.

## How the music stays in time

- The audio file is analyzed in your browser. It stays there unless you set the speaker to My file.
- The speaker plays either the Spotify link or your own file. On the Music page, "The speaker plays" switches between them for each song.
  - Spotify: Limelight does not receive the audio, so your file and the Spotify version must be the same recording for the timing to match.
  - My file: the file is copied to Home Assistant (folder `limelight_audio` in the config folder) and the speaker streams it from there over your home network. It is the same audio you edit against. The speaker fetches it from a link with a long random name and no login.
- At the start of each song, the engine polls the speaker's position. Sonos reports whole seconds, so each poll narrows down when the song began.
- Cut points are whole seconds, because that is what Sonos allows.
- The music offset is set per show. A positive value makes lights fire later. The Showtime nudge adjusts timing during a show, is capped at 5 seconds either way, and resets when a show starts.
- Each light's "ms early" setting, from a flash-against-a-click test, makes that light fire early by that amount.

## The TV screen

The TV page puts videos on a TV through its built-in Chromecast (an LG TV's works; an Apple TV refuses videos from Home Assistant).

- **Before the show:** a waiting video loops on the TV. Start it from the TV page or Showtime.
- **When you press Start:** an intro video plays once, with its sound through the TV's speaker, then the song and lights begin.
- **During the show:** the TV stays dark (a built-in black video, so an OLED screen is fully off).
- **The reveal:** a Reveal marker on the Timeline plays the right answer video, chosen from the sealed answer at that moment, and keeps it looping. Place it about 3 seconds before the tree reveal: a TV takes a moment to start a video.

Videos are stored on Home Assistant like song files, up to 300 MB each. MP4 plays best.

## Keeping your shows safe

- **Earlier versions.** While you edit, Home Assistant keeps a version of each show every 5 minutes (the last 40). On the Shows screen, the clock button lists them; Restore brings one back, and the version it replaces is kept too.
- **Download and Import.** The download button saves a show to a file on your computer. Import on the Shows screen loads a file back as a new show. The file has the timeline, lights, markers and song settings, but not the song audio or the sealed answer.
- **Recently deleted.** A deleted show can be brought back for 30 days, with its sealed answer.

## Two windows at once

Every save says which version of the show it started from. If the show was saved from another window, or from a page left over from an older Limelight, in the meantime, Home Assistant refuses the save instead of overwriting it, and the editor asks whether to load the saved show or keep yours as a separate copy.

## The sealed answer

The Reveal page creates a keeper link. Anyone with the link can open it on a phone without logging in, and pick one of the two reveal colors.

- A link works once. A new link for a show makes earlier unused links stop working.
- The choice is stored in a private Home Assistant storage file. The editor learns only whether a show is sealed, and when.
- Someone with file access to the server could still read that file.
- Rehearsals use the rehearsal color, never the sealed one.

## Services

| Service | Field | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `limelight.start` | `show_id` | yes | none | The id of the show to run. Starts it on the show's speaker. |
| | `rehearsal` | no | `false` | Show the rehearsal color instead of the sealed reveal color. |
| `limelight.stop` | `house_lights` | no | `true` | Put the lights back the way they were before the show. Also pauses the speaker. |
| `limelight.reveal_now` | none | | | Sends the reveal to every light right away. The music keeps playing. |
| `limelight.nudge` | `delta_ms` | yes | none | Positive makes lights fire later, negative earlier. Each call adds to the current nudge. |

## Not in this version

- Microphone "listen once" capture and microphone lock.
- Camera-based light timing.
- Floor plan mode for the stage.
- Hue Entertainment streaming for faster effects.
- Seamless blends between Spotify songs.

## Development

Run the JavaScript unit tests from the repository root:

```
node --test "custom_components/limelight/frontend/test/*.test.js"
```

Run the browser smoke test (needs Chrome and Playwright; the script expects them at the paths set near its top, so adjust those for your machine):

```
node custom_components/limelight/frontend/test/smoke.mjs
```

Run the end-to-end walk-through, which builds a show from nothing through every screen and runs it on the simulated engine (same requirements):

```
node custom_components/limelight/frontend/test/walkthrough.mjs
```

Run the integration tests (needs pytest-homeassistant-custom-component). They include a contract test that replays the editor's real WebSocket messages against the integration:

```
pytest tests
```

To try the editor without Home Assistant, open `custom_components/limelight/frontend/index.html` through any static web server (for example `python3 -m http.server` run inside that folder). It runs with pretend lights and a pretend Sonos speaker.

`PLAN.md` describes what was built and why. `SPEC.md` holds the data model and the contracts between the modules.
