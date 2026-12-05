// Song screen: the speaker, the setlist, and the sound wave, tempo and sections of every song.
// Each song card is built once and then updated in place, so typing never loses focus.

import { h, icon, clear, field, segmented } from '../ui.js';
import * as model from '../../core/model.js';
import * as time from '../../core/time.js';
import * as analyze from '../../core/analyze.js';

export const meta = { id: 'song', title: 'Song' };

export const styles = `
.ll-song-lead { margin: 6px 0 20px; max-width: 70ch; }
.ll-song-stack { display: flex; flex-direction: column; gap: 16px; }
.ll-song-card { display: flex; flex-direction: column; gap: 18px; }
.ll-song-head { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.ll-song-num {
  display: inline-flex; align-items: center; justify-content: center; flex: none;
  width: 34px; height: 34px; border-radius: 50%; background: var(--ll-accent); color: var(--ll-on-accent);
  font-family: var(--ll-display); font-weight: 700;
}
.ll-song-name { flex: 1 1 140px; min-width: 0; font-family: var(--ll-display); font-weight: 700; font-size: 20px; overflow-wrap: anywhere; }
.ll-song-name small { display: block; font-family: var(--ll-font); font-weight: 400; font-size: 13px; color: var(--ll-text-2); }
.ll-song-tools { display: flex; gap: 6px; }
.ll-song-details { border: 1px solid var(--ll-line); border-radius: var(--ll-radius-ctl); background: var(--ll-bg); }
.ll-song-details > summary {
  display: flex; align-items: center; gap: 8px; min-height: 44px; padding: 0 14px; cursor: pointer;
  list-style: none; font-weight: 500; color: var(--ll-text-2); user-select: none;
}
.ll-song-details > summary::-webkit-details-marker { display: none; }
.ll-song-details > summary > .ll-icon:last-child { margin-left: auto; transition: transform .15s; }
.ll-song-details[open] > summary > .ll-icon:last-child { transform: rotate(180deg); }
.ll-song-details > summary:hover { color: var(--ll-text); }
.ll-song-details-body { display: flex; flex-direction: column; gap: 10px; padding: 4px 14px 14px; }
.ll-song-block { display: flex; flex-direction: column; gap: 12px; padding-top: 16px; border-top: 1px solid var(--ll-line); }
.ll-song-block:first-of-type { border-top: 0; padding-top: 0; }
.ll-song-sub { font-family: var(--ll-display); font-weight: 700; font-size: 16px; }
.ll-song-two { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr)); }
.ll-song-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.ll-song-ok { color: var(--ll-ok); }
.ll-song-bad { color: var(--ll-bad); }
.ll-song-hint { font-size: 12.5px; color: var(--ll-text-3); min-height: 18px; }
.ll-song-drop {
  display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px; padding: 12px 14px;
  border: 1px dashed var(--ll-line-strong); border-radius: var(--ll-radius-ctl); color: var(--ll-text-2); font-size: 14px;
}
.ll-song-drop.is-over { border-color: var(--ll-accent); background: rgba(255,180,74,.08); color: var(--ll-text); }
.ll-song-status { display: flex; flex-direction: column; gap: 8px; }
.ll-song-spin {
  width: 16px; height: 16px; border-radius: 50%; flex: none;
  border: 2px solid var(--ll-line-strong); border-top-color: var(--ll-accent); animation: ll-song-spin .8s linear infinite;
}
@keyframes ll-song-spin { to { transform: rotate(360deg); } }
.ll-song-wavebox { position: relative; padding: 0 16px; touch-action: pan-y; user-select: none; -webkit-user-select: none; }
.ll-song-wave { position: relative; height: 120px; border-radius: 10px; background: var(--ll-bg); border: 1px solid var(--ll-line); }
.ll-song-wave canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; border-radius: 10px; }
.ll-song-handle {
  position: absolute; top: -6px; bottom: -6px; width: 32px; margin-left: -16px; cursor: ew-resize; touch-action: none; z-index: 2;
}
.ll-song-handle::before { content: ''; position: absolute; left: 14px; top: 0; bottom: 0; width: 4px; border-radius: 2px; background: var(--ll-accent); box-shadow: 0 0 0 1px rgba(0,0,0,.5); }
.ll-song-handle::after {
  content: ''; position: absolute; left: 6px; top: 50%; width: 20px; height: 28px; margin-top: -14px; border-radius: 7px;
  background: var(--ll-accent); box-shadow: 0 0 0 1px rgba(0,0,0,.5); opacity: .95;
}
.ll-song-handle:focus-visible { outline: none; }
.ll-song-handle:focus-visible::after { box-shadow: 0 0 0 2px var(--ll-bg), 0 0 0 4px #fff; }
.ll-song-head-in::after, .ll-song-head-out::after { }
.ll-song-playhead { position: absolute; top: 0; bottom: 0; width: 2px; margin-left: -1px; background: #fff; opacity: .85; pointer-events: none; z-index: 1; }
.ll-song-times { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 12px; }
.ll-song-times .ll-field { width: 108px; }
.ll-song-plays { align-self: center; margin-left: auto; font-size: 15px; color: var(--ll-text); }
.ll-song-narrow { width: 108px; }
.ll-song-tempo { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 12px; }
.ll-song-tempo .ll-field { width: 120px; }
.ll-song-nudge { display: flex; gap: 6px; }
.ll-song-sections { display: flex; flex-direction: column; gap: 8px; }
.ll-song-sec { display: grid; grid-template-columns: 96px minmax(0, 1fr) 40px; gap: 8px; align-items: center; }
.ll-song-check { display: flex; align-items: center; gap: 10px; min-height: 40px; cursor: pointer; }
.ll-song-check input { width: 20px; height: 20px; accent-color: var(--ll-accent); margin: 0; flex: none; }
.ll-song-vol { display: flex; align-items: center; gap: 12px; }
.ll-song-vol .ll-slider { flex: 1 1 auto; min-width: 0; }
.ll-song-vol output { width: 44px; text-align: right; font-family: var(--ll-mono); color: var(--ll-text-2); }
.ll-song-strip { display: flex; align-items: stretch; height: 56px; border-radius: 10px; overflow: hidden; border: 1px solid var(--ll-line); background: var(--ll-bg); }
.ll-song-seg {
  display: flex; align-items: center; padding: 0 10px; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
  font-size: 13px; font-family: var(--ll-mono); color: var(--ll-text);
}
.ll-song-seg > span { overflow: hidden; text-overflow: ellipsis; }
.ll-song-jump { flex: none; width: 4px; background: var(--ll-accent); }
.ll-song-total { margin-top: 10px; color: var(--ll-text-2); }
.ll-song-explain { display: grid; gap: 14px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr)); margin-top: 16px; }
.ll-song-explain h2 { margin-bottom: 6px; }
@media (max-width: 520px) {
  .ll-song-sec { grid-template-columns: 82px minmax(0, 1fr) 40px; }
  .ll-song-plays { margin-left: 0; width: 100%; }
}
`;

// ---------------------------------------------------------------- helpers

const MIN_GAP = 5;
const WAVE_H = 120;
const SP_URL = /open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:embed\/)?track\/([A-Za-z0-9]+)/i;

/** Turn a pasted Spotify song link into spotify:track:<id>. Other text is returned trimmed. */
function normalizeSpotify(text) {
  const t = String(text || '').trim();
  const m = SP_URL.exec(t);
  return m ? `spotify:track:${m[1]}` : t;
}
const isSpotifyUri = (t) => /^spotify:track:[A-Za-z0-9]+$/.test(t);

const AUDIO_EXT = { 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/flac': 'flac', 'audio/x-flac': 'flac', 'audio/ogg': 'ogg', 'audio/opus': 'opus' };
/** A file name with a usable extension, even for a file restored without its name. */
function audioFileName(file, fallback) {
  const name = String((file && file.name) || fallback || '').trim();
  if (/\.(mp3|m4a|aac|wav|flac|ogg|opus)$/i.test(name)) return name;
  const ext = AUDIO_EXT[String((file && file.type) || '').toLowerCase()];
  return ext ? `${name || 'song'}.${ext}` : name;
}

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
const round1 = (v) => Math.round(v * 10) / 10;
const round2 = (v) => Math.round(v * 100) / 100;
const round3 = (v) => Math.round(v * 1000) / 1000;

const maxPoint = (seg) => Math.max(1, Math.floor(seg.trackDuration));
const gapOf = (seg) => Math.min(MIN_GAP, maxPoint(seg));

function clampPoint(seg, which, v) {
  const max = maxPoint(seg);
  const gap = gapOf(seg);
  const r = Math.round(v);
  if (which === 'in') return clamp(r, 0, Math.max(0, Math.min(seg.out, max) - gap));
  return clamp(r, Math.min(max, seg.in + gap), max);
}

/** m:ss, or m:ss.d when the time is not a whole second. */
function fmtSec(t) {
  return Math.abs(t - Math.round(t)) < 0.05 ? time.fmtClock(Math.round(t)) : time.fmtTime(t, 1);
}

function focused(el) {
  const root = el.getRootNode();
  return !!root && root.activeElement === el;
}

/** Set a control's value unless the user is typing in it. */
function setValue(el, value, force) {
  const v = String(value);
  if (el.value === v) return;
  if (!force && focused(el)) return;
  el.value = v;
}

function btn(label, { ic, cls = '', onClick, title, disabled } = {}) {
  return h('button', {
    type: 'button', class: `ll-btn ${cls}`.trim(), onClick, title, disabled: !!disabled,
  }, ic ? icon(ic, 16) : null, label);
}

function iconBtn(ic, label, onClick, cls = '') {
  return h('button', {
    type: 'button', class: `ll-btn ll-btn--icon ${cls}`.trim(), title: label, onClick, attrs: { 'aria-label': label },
  }, icon(ic, 18));
}

// ------------------------------------------------------------------ mount

export function mount(root, ctx) {
  const { store, api } = ctx;
  const cards = new Map(); // segment id -> card
  const disposers = [];
  let alive = true;
  let timingToastAt = 0;
  let pendingFocus = null;
  let listening = null; // segment id being previewed with "Listen"
  const lengthTouched = new Set();

  const getShow = () => store.get().show;
  const hasClips = () => !!getShow()?.tracks.some((t) => t.clips.length);

  function timingChanged() {
    if (!hasClips()) return;
    const now = Date.now();
    if (now - timingToastAt < 4000) return;
    timingToastAt = now;
    ctx.toast('Song timing changed. Check the timeline.', 'warn');
  }

  function updSeg(id, fn, label, opts) {
    store.update((show) => {
      const s = show.segments.find((x) => x.id === id);
      if (s) fn(s, show);
    }, { label, ...opts });
  }

  // ------------------------------------------------------------ page shell
  const page = h('div', { class: 'll-page' });
  root.appendChild(page);

  page.appendChild(h('h1', { class: 'll-h1' }, 'Pick the songs and the speaker'));
  page.appendChild(h('p', { class: 'll-muted ll-song-lead' },
    'Songs play from Spotify on your speaker. Add each song\'s link, choose where it starts and ends, and drop in an audio file you own so Limelight can see the wave and the beat.'));

  const stack = h('div', { class: 'll-song-stack' });
  page.appendChild(stack);

  // ----------------------------------------------------------- speaker card
  const speakerSel = h('select', { class: 'll-select' });
  const volCheck = h('input', { type: 'checkbox' });
  const volSlider = h('input', { type: 'range', class: 'll-slider', min: 0, max: 100, step: 1, value: 40, attrs: { 'aria-label': 'Volume' } });
  const volOut = h('output', null, '40');
  let speakerSig = '';

  function speakerOptions() {
    const states = api.getStates() || {};
    return Object.keys(states).filter((id) => id.startsWith('media_player.'))
      .map((id) => ({ id, name: states[id]?.attributes?.friendly_name || id }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  function paintSpeaker(force) {
    const show = getShow();
    if (!show) return;
    const opts = speakerOptions();
    const sig = JSON.stringify([opts, show.speaker]);
    if (sig !== speakerSig && (force || !focused(speakerSel))) {
      speakerSig = sig;
      clear(speakerSel);
      speakerSel.appendChild(h('option', { value: '' }, opts.length ? 'Choose a speaker' : 'No speakers found'));
      for (const o of opts) speakerSel.appendChild(h('option', { value: o.id }, `${o.name} (${o.id})`));
      if (show.speaker && !opts.some((o) => o.id === show.speaker)) {
        speakerSel.appendChild(h('option', { value: show.speaker }, `${show.speaker} (not found)`));
      }
      speakerSel.value = show.speaker || '';
    } else if (!focused(speakerSel)) {
      speakerSel.value = show.speaker || '';
    }
    const on = show.volume != null;
    volCheck.checked = on;
    volSlider.disabled = !on;
    if (!focused(volSlider) || force) {
      const pct = on ? Math.round(show.volume * 100) : Number(volSlider.value) || 40;
      volSlider.value = String(pct);
      volOut.textContent = on ? String(pct) : '';
    }
  }

  speakerSel.addEventListener('change', () => {
    const v = speakerSel.value || null;
    store.update((s) => { s.speaker = v; }, { label: 'Speaker' });
  });
  volCheck.addEventListener('change', () => {
    const v = volCheck.checked ? clamp(Number(volSlider.value) || 40, 0, 100) / 100 : null;
    store.update((s) => { s.volume = v; }, { label: 'Volume' });
    paintSpeaker(true);
  });
  volSlider.addEventListener('input', () => { volOut.textContent = volSlider.value; });
  volSlider.addEventListener('change', () => {
    const v = clamp(Number(volSlider.value), 0, 100) / 100;
    store.update((s) => { s.volume = v; }, { label: 'Volume' });
  });

  const speakerCard = h('section', { class: 'll-card ll-col', attrs: { 'aria-labelledby': 'll-song-speaker-h' } },
    h('h2', { class: 'll-h2', id: 'll-song-speaker-h' }, 'Speaker'),
    field('Play the music on', speakerSel),
    h('div', { class: 'll-col', style: 'gap:4px' },
      h('label', { class: 'll-song-check' }, volCheck, 'Set the volume when the show starts'),
      h('div', { class: 'll-song-vol' }, volSlider, volOut)),
    h('div', { class: 'll-note' }, icon('info'), 'Turn off crossfade in Spotify first, so each song starts clean.'));
  stack.appendChild(speakerCard);

  // ---------------------------------------------------------- setlist area
  const listEl = h('div', { class: 'll-song-stack' });
  const emptyEl = h('div', { class: 'll-empty' },
    icon('music', 28),
    h('h2', { class: 'll-h2' }, 'No songs yet'),
    h('p', null, 'A show needs at least one song.'),
    btn('Add your first song', { ic: 'plus', cls: 'll-btn--primary', onClick: () => addSong() }));
  const addBtn = btn('Add a song', { ic: 'plus', onClick: () => addSong() });
  const addRow = h('div', null, addBtn);
  stack.appendChild(listEl);
  stack.appendChild(emptyEl);
  stack.appendChild(addRow);

  const stripEl = h('div', { class: 'll-song-strip', attrs: { role: 'img' } });
  const totalEl = h('p', { class: 'll-song-total' });
  const wholeCard = h('section', { class: 'll-card', attrs: { 'aria-labelledby': 'll-song-whole-h' } },
    h('h2', { class: 'll-h2', id: 'll-song-whole-h', style: 'margin-bottom:12px' }, 'The whole show'), stripEl, totalEl);
  stack.appendChild(wholeCard);

  const explainEl = h('div', { class: 'll-song-explain' },
    h('section', { class: 'll-card' },
      h('h2', { class: 'll-h2' }, 'What a jump sounds like'),
      h('p', { class: 'll-muted' }, 'Spotify can\'t blend two songs, so each jump is a clean cut with a short silence while the speaker loads the next one. Sonos can only jump to a whole second.')),
    h('section', { class: 'll-card' },
      h('h2', { class: 'll-h2' }, 'Want it seamless?'),
      h('p', { class: 'll-muted' }, 'Mix the songs into one audio file you own and use that as a single song.')));
  stack.appendChild(explainEl);

  function addSong() {
    const seg = model.newSegment({ trackDuration: 180 });
    pendingFocus = seg.id;
    store.update((s) => { s.segments.push(seg); }, { label: 'Add song' });
  }

  function paintStrip() {
    const show = getShow();
    clear(stripEl);
    if (!show) return;
    const segs = show.segments;
    segs.forEach((seg, i) => {
      const d = model.segmentDur(seg);
      if (i > 0) stripEl.appendChild(h('div', { class: 'll-song-jump' }));
      const label = `Song ${i + 1}, ${time.fmtClock(d)}`;
      stripEl.appendChild(h('div', {
        class: 'll-song-seg', title: `${label}${seg.title ? `: ${seg.title}` : ''}`,
        style: { flex: `${Math.max(d, 0.5)} 1 0`, background: i % 2 ? 'rgba(255,180,74,.10)' : 'rgba(255,180,74,.20)' },
      }, h('span', null, label)));
    });
    const total = model.showDuration(show);
    const jumps = Math.max(0, segs.length - 1);
    totalEl.textContent = `${time.fmtClock(total)} of music${jumps ? `, ${jumps} ${jumps === 1 ? 'jump' : 'jumps'}` : ''}`;
    stripEl.setAttribute('aria-label', totalEl.textContent);
  }

  // ------------------------------------------------------------- song cards
  function createCard(segId) {
    const latest = () => getShow()?.segments.find((s) => s.id === segId) || null;
    const indexNow = () => getShow()?.segments.findIndex((s) => s.id === segId) ?? -1;
    const ui = { busy: false, error: '', result: '', lowConf: false, mismatch: '', taps: [], tapMsg: '', linkText: null, rebuildSections: false, focusSection: null };
    const subs = [];
    let drawSig = '';

    // ---- header
    const numEl = h('span', { class: 'll-song-num' });
    const nameEl = h('div', { class: 'll-song-name' });
    const upBtn = iconBtn('chevronDown', 'Move this song down', () => move(1));
    const upBtn2 = iconBtn('chevronDown', 'Move this song up', () => move(-1));
    upBtn2.firstChild.style.transform = 'rotate(180deg)';
    const rmBtn = iconBtn('trash', 'Remove this song', () => removeSong(), 'll-btn--danger');

    function move(dir) {
      const i = indexNow();
      const j = i + dir;
      const show = getShow();
      if (i < 0 || j < 0 || j >= show.segments.length) return;
      store.update((s) => { const [x] = s.segments.splice(i, 1); s.segments.splice(j, 0, x); }, { label: 'Move song' });
      timingChanged();
      requestAnimationFrame(() => {
        const c = cards.get(segId);
        if (!c) return;
        const first = dir < 0 ? upBtn2 : upBtn;
        const other = dir < 0 ? upBtn : upBtn2;
        (first.disabled ? other : first).focus();
      });
    }
    async function removeSong() {
      const ok = await ctx.confirm('Remove this song from the show?', 'Remove');
      if (!ok || !alive) return;
      store.update((s) => { s.segments = s.segments.filter((x) => x.id !== segId); }, { label: 'Remove song' });
      timingChanged();
    }

    // ---- song details
    const titleIn = h('input', { class: 'll-input', type: 'text', maxLength: 120, placeholder: 'Song title' });
    const artistIn = h('input', { class: 'll-input', type: 'text', maxLength: 120, placeholder: 'Artist' });
    titleIn.addEventListener('change', () => updSeg(segId, (s) => { s.title = titleIn.value.trim(); }, 'Song title'));
    artistIn.addEventListener('change', () => updSeg(segId, (s) => { s.artist = artistIn.value.trim(); }, 'Song artist'));

    const linkIn = h('input', { class: 'll-input ll-mono', type: 'text', placeholder: 'Paste a Spotify song link', autocomplete: 'off', spellcheck: false });
    const linkHint = h('div', { class: 'll-song-hint', attrs: { 'aria-live': 'polite' } });
    function paintLinkHint(text) {
      const t = String(text || '').trim();
      linkHint.className = 'll-song-hint';
      if (!t) { linkHint.textContent = 'In Spotify, open the song, choose Share, then Copy Song Link.'; return; }
      if (isSpotifyUri(normalizeSpotify(t))) { linkHint.classList.add('ll-song-ok'); linkHint.textContent = 'Looks good'; }
      else { linkHint.classList.add('ll-song-bad'); linkHint.textContent = 'This does not look like a Spotify song link'; }
    }
    linkIn.addEventListener('input', () => paintLinkHint(linkIn.value));
    linkIn.addEventListener('change', () => {
      const norm = normalizeSpotify(linkIn.value);
      linkIn.value = norm;
      paintLinkHint(norm);
      updSeg(segId, (s) => { s.uri = norm; }, 'Spotify link');
    });

    // ---- what the speaker plays: the Spotify link, or the user's own file kept on Home Assistant
    const up = { busy: false, error: '' };
    const sourceSeg = segmented([{ value: 'spotify', label: 'Spotify' }, { value: 'file', label: 'My file' }], 'spotify', (v) => chooseSource(v));
    const sourceHint = h('div', { class: 'll-song-hint', attrs: { 'aria-live': 'polite' } });

    /** Send this song's file to Home Assistant and switch the speaker to it. */
    async function sendFileToHa() {
      const seg = latest();
      const file = ctx.transport.getFile(segId);
      if (!seg || !file || up.busy) return false;
      const name = audioFileName(file, seg.fileLabel);
      up.busy = true; up.error = '';
      paintSource();
      let ok = false;
      try {
        const res = await api.uploadAudio(file, { name, replace: seg.fileKey || undefined });
        if (!res || !res.key) throw new Error('Home Assistant did not keep the file.');
        if (alive && latest()) {
          updSeg(segId, (s) => { s.fileKey = res.key; s.fileLabel = name; s.playFile = true; }, 'Speaker plays my file');
          ok = true;
        }
      } catch (e) {
        console.warn(e);
        up.error = `The file could not be sent to Home Assistant. ${e && e.message ? e.message : ''}`.trim();
      } finally {
        up.busy = false;
        if (alive) paintSource();
      }
      return ok;
    }
    async function chooseSource(v) {
      const seg = latest();
      if (!seg) return;
      up.error = '';
      if (v === 'spotify') { updSeg(segId, (s) => { s.playFile = false; }, 'Speaker plays Spotify'); paintSource(); return; }
      if (seg.fileKey) { updSeg(segId, (s) => { s.playFile = true; }, 'Speaker plays my file'); paintSource(); return; }
      if (!ctx.transport.getFile(segId)) {
        up.error = 'Add the song file under Sound wave first, then choose My file.';
        paintSource();
        return;
      }
      await sendFileToHa();
    }
    function paintSource() {
      const seg = latest();
      if (!seg) return;
      sourceSeg.setValue(seg.playFile ? 'file' : 'spotify');
      for (const b of sourceSeg.querySelectorAll('button')) b.disabled = up.busy;
      sourceHint.className = 'll-song-hint';
      if (up.busy) sourceHint.textContent = 'Sending the file to Home Assistant';
      else if (up.error) { sourceHint.classList.add('ll-song-bad'); sourceHint.textContent = up.error; }
      else if (seg.playFile) {
        sourceHint.classList.add('ll-song-ok');
        sourceHint.textContent = `The speaker plays ${seg.fileLabel || 'your file'} from Home Assistant: the same audio you see in the sound wave.`;
      } else sourceHint.textContent = 'The speaker plays the Spotify link. Choose My file to play the file from Sound wave instead.';
      if (seg.playFile && !String(seg.uri || '').trim() && !focused(linkIn)) {
        linkHint.className = 'll-song-hint';
        linkHint.textContent = 'Not needed while the speaker plays your file.';
      }
    }

    const testBtn = btn('Test on speaker', { ic: 'play', onClick: () => testOnSpeaker() });
    const stopBtn = btn('Stop', { ic: 'stop', onClick: () => stopSpeaker() });
    const lenBtn = btn('', { ic: 'clock', onClick: () => useSpeakerLength() });
    lenBtn.hidden = true;
    const testHint = h('div', { class: 'll-song-hint', attrs: { 'aria-live': 'polite' } });

    async function testOnSpeaker() {
      const show = getShow(); const seg = latest();
      if (!show?.speaker || !seg || !model.segmentUri(seg)) return;
      try {
        // A stored file is played from a link Home Assistant hands out for the speaker.
        const uri = seg.playFile && seg.fileKey ? (await api.audioUrl(seg.fileKey)).url : seg.uri;
        await api.callService('media_player', 'play_media', { entity_id: show.speaker, media_content_id: uri, media_content_type: 'music' });
        ctx.toast('Sent to the speaker.', 'ok');
      } catch (e) {
        console.warn(e);
        ctx.toast('Could not reach the speaker.', 'error');
      }
    }
    async function stopSpeaker() {
      const show = getShow();
      if (!show?.speaker) return;
      try { await api.callService('media_player', 'media_pause', { entity_id: show.speaker }); }
      catch (e) { console.warn(e); ctx.toast('Could not reach the speaker.', 'error'); }
    }
    function speakerLength() {
      const show = getShow();
      const e = show?.speaker ? (api.getStates() || {})[show.speaker] : null;
      const d = e?.attributes?.media_duration;
      return e && e.state === 'playing' && typeof d === 'number' && d > 0 ? Math.round(d) : null;
    }
    function useSpeakerLength() {
      const d = speakerLength();
      if (d != null) setLength(d);
    }
    function paintTest() {
      const show = getShow(); const seg = latest();
      if (!show || !seg) return;
      const noSpeaker = !show.speaker;
      const noLink = !model.segmentUri(seg);
      testBtn.disabled = noSpeaker || noLink;
      stopBtn.disabled = noSpeaker;
      testHint.textContent = noSpeaker && noLink ? 'Pick a speaker and add a link to test.'
        : noSpeaker ? 'Pick a speaker above to test.' : noLink ? 'Add a Spotify link to test.' : '';
      const d = speakerLength();
      lenBtn.hidden = d == null;
      if (d != null) lenBtn.lastChild.textContent = `Use this length (${time.fmtClock(d)})`;
    }

    // ---- sound wave file
    const fileIn = h('input', { type: 'file', accept: 'audio/*,.mp3,.m4a,.aac,.wav,.flac,.ogg,.opus', hidden: true, attrs: { 'aria-label': 'Audio file for the sound wave' } });
    const fileBtn = btn('Add the sound wave from a file', { ic: 'upload', onClick: () => fileIn.click() });
    const dropEl = h('div', { class: 'll-song-drop' }, fileBtn, h('span', null, 'or drop an audio file here. It stays in this browser unless you set the speaker to My file.'), fileIn);
    const statusEl = h('div', { class: 'll-song-status', attrs: { 'aria-live': 'polite' } });
    fileIn.addEventListener('change', () => { const f = fileIn.files && fileIn.files[0]; fileIn.value = ''; if (f) handleFile(f); });
    dropEl.addEventListener('dragover', (e) => { e.preventDefault(); dropEl.classList.add('is-over'); });
    dropEl.addEventListener('dragleave', () => dropEl.classList.remove('is-over'));
    dropEl.addEventListener('drop', (e) => {
      e.preventDefault(); dropEl.classList.remove('is-over');
      const f = e.dataTransfer?.files?.[0];
      if (f) handleFile(f);
    });

    const lengthWasSet = (seg) => seg.peaks.length > 0 || seg.trackDuration !== 180 || lengthTouched.has(seg.id);

    async function handleFile(file) {
      if (ui.busy) return;
      ui.busy = true; ui.error = ''; ui.result = ''; ui.lowConf = false; ui.mismatch = '';
      paintStatus();
      try {
        const { samples, sampleRate } = await ctx.transport.loadFile(segId, file);
        await new Promise((r) => setTimeout(r, 30)); // let the spinner paint before the heavy part
        const res = analyze.analyzeSamples(samples, sampleRate);
        if (!alive) return;
        let seg = latest();
        if (!seg) return;
        let replace = true;
        if (seg.sections.length && res.sections.length) {
          replace = await ctx.confirm('Replace the song sections with new ones?', 'Replace');
          if (!alive) return;
          seg = latest();
          if (!seg) return;
        }
        const wasSet = lengthWasSet(seg);
        const oldDur = seg.trackDuration;
        const oldOut = seg.out;
        const bpm = clamp(round1(res.bpm), 40, 220);
        updSeg(segId, (s) => {
          s.peaks = res.peaks;
          s.peaksPerSec = res.peaksPerSec;
          s.bpm = bpm;
          s.beatOffset = Math.max(0, round3(res.beatOffset));
          s.trackDuration = Math.max(1, round2(res.duration));
          const max = maxPoint(s);
          if (s.out >= Math.floor(oldDur) || s.out > max) s.out = max;
          if (s.in > s.out - gapOf(s)) s.in = Math.max(0, s.out - gapOf(s));
          if (replace) s.sections = res.sections;
        }, 'Add sound wave');
        const after = latest();
        if (after && after.out !== oldOut) timingChanged();
        if (after && after.fileKey) {
          // Home Assistant holds the previous file. Replace it, or forget it if Spotify is in use.
          if (after.playFile) sendFileToHa();
          else updSeg(segId, (s) => { s.fileKey = ''; s.fileLabel = ''; }, 'Add sound wave');
        }
        const n = (replace ? res.sections : seg.sections).length;
        ui.result = `${round1(bpm)} beats a minute, ${n} ${n === 1 ? 'section' : 'sections'}`;
        ui.lowConf = res.confidence < 0.3;
        if (wasSet && Math.abs(res.duration - oldDur) > 2) {
          ui.mismatch = `This file is ${time.fmtClock(res.duration)} long, but the song was ${time.fmtClock(oldDur)}. It may be a different version of the song.`;
        }
      } catch (e) {
        console.warn(e);
        ui.error = 'That file could not be read. Try an MP3, M4A, WAV or FLAC file.';
      } finally {
        ui.busy = false;
        if (alive) { paintStatus(); paintAll(false); }
      }
    }

    function paintStatus() {
      clear(statusEl);
      fileBtn.disabled = ui.busy;
      if (ui.busy) {
        statusEl.appendChild(h('div', { class: 'll-row', style: 'gap:10px' }, h('span', { class: 'll-song-spin' }), 'Reading the song and finding the beat'));
        return;
      }
      if (ui.error) statusEl.appendChild(h('div', { class: 'll-note ll-note--warn' }, icon('alert'), ui.error));
      if (ui.result) statusEl.appendChild(h('div', { class: 'll-note ll-note--ok' }, icon('check'), ui.result));
      if (ui.lowConf) statusEl.appendChild(h('div', { class: 'll-note ll-note--warn' }, icon('alert'), 'The beat was hard to find. Check it with Tap tempo.'));
      if (ui.mismatch) statusEl.appendChild(h('div', { class: 'll-note ll-note--warn' }, icon('alert'), ui.mismatch));
      const seg = latest();
      if (!ui.result && !ui.error && seg && seg.peaks.length) {
        statusEl.appendChild(h('div', { class: 'll-song-hint' }, ctx.transport.hasAudio(segId)
          ? 'Sound wave loaded. The audio is ready to preview in this browser.'
          : 'Sound wave saved with the show. Add the file again to hear it in previews.'));
      }
    }

    // ---- wave with handles
    const canvas = h('canvas', { attrs: { 'aria-hidden': 'true' } });
    const hIn = h('div', { class: 'll-song-handle', tabIndex: 0, role: 'slider', attrs: { 'aria-label': 'Start point handle', 'aria-orientation': 'horizontal' } });
    const hOut = h('div', { class: 'll-song-handle', tabIndex: 0, role: 'slider', attrs: { 'aria-label': 'End point handle', 'aria-orientation': 'horizontal' } });
    const playhead = h('div', { class: 'll-song-playhead', hidden: true });
    const wave = h('div', { class: 'll-song-wave' }, canvas, playhead, hIn, hOut);
    const waveBox = h('div', { class: 'll-song-wavebox' }, wave);

    const whichOf = (el) => (el === hIn ? 'in' : 'out');
    function commitPoint(which, value, undo = true) {
      const seg = latest();
      if (!seg) return false;
      const v = clampPoint(seg, which, value);
      if (v === seg[which]) return false;
      updSeg(segId, (s) => { s[which] = v; }, which === 'in' ? 'Song start' : 'Song end', { undo });
      return true;
    }
    for (const el of [hIn, hOut]) {
      el.addEventListener('keydown', (e) => {
        const seg = latest();
        if (!seg) return;
        const which = whichOf(el);
        const big = e.shiftKey ? 5 : 1;
        let target = null;
        if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') target = seg[which] - big;
        else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') target = seg[which] + big;
        else if (e.key === 'PageDown') target = seg[which] - 10;
        else if (e.key === 'PageUp') target = seg[which] + 10;
        else if (e.key === 'Home') target = which === 'in' ? 0 : -Infinity;
        else if (e.key === 'End') target = which === 'out' ? Infinity : -Infinity;
        if (target == null) return;
        e.preventDefault();
        if (e.key === 'End' && which === 'in') target = seg.out - gapOf(seg);
        if (e.key === 'Home' && which === 'out') target = seg.in + gapOf(seg);
        if (commitPoint(which, clamp(target, -1e6, 1e6))) timingChanged();
      });
    }

    let drag = null;
    waveBox.addEventListener('pointerdown', (e) => {
      const seg = latest();
      if (!seg || e.button > 0) return;
      const rect = wave.getBoundingClientRect();
      if (!rect.width) return;
      const dur = Math.max(1, seg.trackDuration);
      const px = e.clientX - rect.left;
      const xIn = (seg.in / dur) * rect.width;
      const xOut = (seg.out / dur) * rect.width;
      const dIn = Math.abs(px - xIn);
      const dOut = Math.abs(px - xOut);
      let which = dIn < dOut ? 'in' : dOut < dIn ? 'out' : (px < xIn ? 'in' : 'out');
      if (Math.min(dIn, dOut) > 24) return;
      e.preventDefault();
      drag = { which, offset: (which === 'in' ? xIn : xOut) - px, changed: false, first: true };
      (which === 'in' ? hIn : hOut).focus({ preventScroll: true });
      try { waveBox.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    });
    waveBox.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const seg = latest();
      if (!seg) return;
      const rect = wave.getBoundingClientRect();
      const dur = Math.max(1, seg.trackDuration);
      const t = ((e.clientX - rect.left + drag.offset) / rect.width) * dur;
      if (commitPoint(drag.which, t, drag.first)) { drag.first = false; drag.changed = true; }
    });
    const endDrag = () => {
      if (!drag) return;
      const changed = drag.changed;
      drag = null;
      if (changed) timingChanged();
    };
    waveBox.addEventListener('pointerup', endDrag);
    waveBox.addEventListener('pointercancel', endDrag);

    const startIn = h('input', { class: 'll-input ll-mono', type: 'text', placeholder: '0:00', autocomplete: 'off' });
    const endIn = h('input', { class: 'll-input ll-mono', type: 'text', placeholder: '3:00', autocomplete: 'off' });
    const playsEl = h('div', { class: 'll-song-plays ll-mono', attrs: { 'aria-live': 'polite' } });
    for (const [el, which] of [[startIn, 'in'], [endIn, 'out']]) {
      el.addEventListener('change', () => {
        const v = time.parseTime(el.value);
        if (!Number.isFinite(v)) { ctx.toast('Use minutes and seconds, like 1:05.', 'warn'); paintAll(true); return; }
        if (commitPoint(which, v)) timingChanged();
        paintAll(true);
      });
    }

    const lenIn = h('input', { class: 'll-input ll-mono', type: 'text', placeholder: '3:00', autocomplete: 'off' });
    function setLength(sec) {
      const seg = latest();
      if (!seg) return;
      const d = Math.max(MIN_GAP, Math.round(sec));
      lengthTouched.add(segId);
      const oldOut = seg.out;
      updSeg(segId, (s) => {
        s.trackDuration = d;
        const max = maxPoint(s);
        if (s.out >= Math.floor(seg.trackDuration) || s.out > max) s.out = max;
        if (s.in > s.out - gapOf(s)) s.in = Math.max(0, s.out - gapOf(s));
      }, 'Song length');
      if (latest()?.out !== oldOut) timingChanged();
      paintAll(true);
    }
    lenIn.addEventListener('change', () => {
      const v = time.parseTime(lenIn.value);
      if (!Number.isFinite(v) || v < MIN_GAP) { ctx.toast('Use minutes and seconds, like 3:12.', 'warn'); paintAll(true); return; }
      setLength(v);
    });

    // ---- tempo
    const bpmIn = h('input', { class: 'll-input', type: 'number', min: 40, max: 220, step: 0.1, inputMode: 'decimal' });
    const tapBtn = btn('Tap tempo', { ic: 'target', onClick: () => tap() });
    const tapMsg = h('div', { class: 'll-song-hint', attrs: { 'aria-live': 'polite' } });
    const offIn = h('input', { class: 'll-input', type: 'number', min: 0, step: 0.01, inputMode: 'decimal' });
    const barSel = h('select', { class: 'll-select' }, [3, 4, 6].map((n) => h('option', { value: n }, String(n))));
    const listenBtn = btn('Listen', { ic: 'play', onClick: () => listen() });

    bpmIn.addEventListener('change', () => {
      const v = Number(bpmIn.value);
      if (!bpmIn.value.trim() || !Number.isFinite(v)) { paintAll(true); return; }
      const b = clamp(round1(v), 40, 220);
      updSeg(segId, (s) => { s.bpm = b; }, 'Tempo');
      paintAll(true);
    });
    function tap() {
      const now = performance.now() / 1000;
      const last = ui.taps[ui.taps.length - 1];
      if (last != null && now - last > 2.5) ui.taps = [];
      ui.taps.push(now);
      if (ui.taps.length > 8) ui.taps.shift();
      if (ui.taps.length < 4) {
        ui.tapMsg = `${ui.taps.length} ${ui.taps.length === 1 ? 'tap' : 'taps'}. Keep going to at least 4.`;
      } else {
        const r = analyze.tapTempo(ui.taps);
        if (r && Number.isFinite(r.bpm)) {
          const b = clamp(round1(r.bpm), 40, 220);
          updSeg(segId, (s) => { s.bpm = b; }, 'Tap tempo');
          ui.tapMsg = `Tempo set to ${b}. Keep tapping to refine it.`;
        }
      }
      tapMsg.textContent = ui.tapMsg;
      paintAll(false);
    }
    offIn.addEventListener('change', () => {
      const v = Number(offIn.value);
      if (!offIn.value.trim() || !Number.isFinite(v)) { paintAll(true); return; }
      updSeg(segId, (s) => { s.beatOffset = Math.max(0, round3(v)); }, 'First beat');
      paintAll(true);
    });
    function nudge(ms) {
      const seg = latest();
      if (!seg) return;
      updSeg(segId, (s) => { s.beatOffset = Math.max(0, round3(s.beatOffset + ms / 1000)); }, 'Nudge first beat');
      paintAll(true);
    }
    barSel.addEventListener('change', () => updSeg(segId, (s) => { s.beatsPerBar = Number(barSel.value); }, 'Beats per bar'));

    function listen() {
      const st = store.get();
      if (st.playing === 'preview' && listening === segId) { ctx.transport.pause(); listening = null; return; }
      const show = getShow();
      const i = indexNow();
      if (!show || i < 0) return;
      ctx.transport.pause();
      ctx.transport.seek(model.segmentStarts(show)[i]);
      listening = segId;
      ctx.transport.play();
    }
    function paintListen() {
      const on = store.get().playing === 'preview' && listening === segId;
      listenBtn.replaceChildren(icon(on ? 'pause' : 'play', 16), on ? 'Stop listening' : 'Listen');
    }

    // ---- sections
    const secList = h('div', { class: 'll-song-sections' });
    const secSummary = h('span', null, 'Sections');
    let secRows = [];
    const addSecBtn = btn('Add section at the playhead', { ic: 'plus', onClick: () => addSection() });

    function sortSections(s) { s.sections.sort((a, b) => a.t - b.t); }
    function addSection() {
      const show = getShow(); const seg = latest(); const i = indexNow();
      if (!seg) return;
      const s0 = model.segmentStarts(show)[i];
      const tNow = store.get().t;
      let t;
      if (tNow >= s0 && tNow <= s0 + model.segmentDur(seg)) t = seg.in + (tNow - s0);
      else { t = seg.in; ctx.toast('The playhead is not in this song, so the section starts at the start point.', 'info'); }
      t = clamp(round1(t), 0, seg.trackDuration);
      ui.rebuildSections = true;
      ui.focusSection = { t, field: 'name' };
      updSeg(segId, (s) => { s.sections.push({ t, name: 'New section' }); sortSections(s); }, 'Add section');
    }
    function buildSecRows(seg) {
      clear(secList);
      secRows = seg.sections.map((sec, i) => {
        const tIn = h('input', { class: 'll-input ll-mono', type: 'text', autocomplete: 'off', attrs: { 'aria-label': `Time of section ${i + 1}` } });
        const nIn = h('input', { class: 'll-input', type: 'text', maxLength: 40, autocomplete: 'off', attrs: { 'aria-label': `Name of section ${i + 1}` } });
        const rm = iconBtn('trash', `Remove section ${sec.name}`, () => {
          ui.rebuildSections = true;
          updSeg(segId, (s) => { s.sections.splice(i, 1); }, 'Remove section');
        });
        tIn.addEventListener('change', () => {
          const v = time.parseTime(tIn.value);
          if (!Number.isFinite(v)) { ctx.toast('Use minutes and seconds, like 1:05.', 'warn'); paintAll(true); return; }
          const cur = latest();
          const t = clamp(round1(v), 0, cur ? cur.trackDuration : v);
          ui.rebuildSections = true;
          ui.focusSection = { t, field: 'name' };
          updSeg(segId, (s) => { if (s.sections[i]) { s.sections[i].t = t; sortSections(s); } }, 'Section time');
        });
        nIn.addEventListener('change', () => {
          const name = nIn.value.trim() || 'Section';
          updSeg(segId, (s) => { if (s.sections[i]) s.sections[i].name = name; }, 'Section name');
          nIn.value = name;
        });
        secList.appendChild(h('div', { class: 'll-song-sec' }, tIn, nIn, rm));
        return { tIn, nIn, rm };
      });
      if (!seg.sections.length) secList.appendChild(h('div', { class: 'll-song-hint' }, 'No sections yet. Adding the sound wave finds them for you, or add your own.'));
    }
    function paintSections(seg) {
      if (ui.rebuildSections || secRows.length !== seg.sections.length) {
        ui.rebuildSections = false;
        buildSecRows(seg);
        const f = ui.focusSection;
        ui.focusSection = null;
        if (f) {
          const k = seg.sections.findIndex((s) => Math.abs(s.t - f.t) < 1e-6);
          const row = secRows[k];
          if (row) requestAnimationFrame(() => { (f.field === 'name' ? row.nIn : row.tIn).focus(); if (f.field === 'name') row.nIn.select(); });
        }
      }
      seg.sections.forEach((sec, i) => {
        const row = secRows[i];
        if (!row) return;
        setValue(row.tIn, fmtSec(sec.t));
        setValue(row.nIn, sec.name);
      });
    }

    // ---- jump look
    const gapSel = h('select', { class: 'll-select' },
      h('option', { value: 'blackout' }, 'Go dark'), h('option', { value: 'hold' }, 'Hold the last color'));
    gapSel.addEventListener('change', () => updSeg(segId, (s) => { s.gapLook = gapSel.value; }, 'Jump look'));
    const gapField = field('During the jump into this song', gapSel);

    // ---- assemble
    const el = h('section', { class: 'll-card ll-song-card', dataset: { seg: segId }, attrs: { 'aria-labelledby': `ll-song-h-${segId}` } },
      h('div', { class: 'll-song-head' }, numEl, nameEl, h('div', { class: 'll-song-tools' }, upBtn2, upBtn, rmBtn)),
      h('div', { class: 'll-song-block' },
        h('div', { class: 'll-song-two' }, field('Title', titleIn), field('Artist', artistIn)),
        field('The speaker plays', sourceSeg),
        sourceHint,
        field('Spotify link', linkIn, null),
        linkHint,
        h('details', { class: 'll-song-details' },
          h('summary', null, icon('speaker', 16), 'Test on the speaker', icon('chevronDown', 16)),
          h('div', { class: 'll-song-details-body' },
            h('div', { class: 'll-song-actions' }, testBtn, stopBtn, lenBtn),
            testHint))),
      h('div', { class: 'll-song-block' },
        h('h3', { class: 'll-song-sub' }, 'Sound wave'),
        dropEl, statusEl,
        waveBox,
        h('div', { class: 'll-song-times' }, field('Starts at', startIn), field('Ends at', endIn), playsEl),
        h('div', { class: 'll-song-times' }, field('Song length', lenIn, 'Only needed with no file'))),
      h('div', { class: 'll-song-block' },
        h('h3', { class: 'll-song-sub' }, 'Tempo'),
        h('div', { class: 'll-song-tempo' },
          field('Beats a minute', bpmIn),
          h('div', { class: 'll-col', style: 'gap:6px' }, tapBtn),
          field('First beat at (seconds)', offIn),
          h('div', { class: 'll-song-nudge' }, btn('−10 ms', { onClick: () => nudge(-10) }), btn('+10 ms', { onClick: () => nudge(10) })),
          field('Beats per bar', barSel),
          listenBtn),
        tapMsg),
      h('div', { class: 'll-song-block' },
        h('details', { class: 'll-song-details' },
          h('summary', null, icon('clock', 16), secSummary, icon('chevronDown', 16)),
          h('div', { class: 'll-song-details-body' }, secList, h('div', null, addSecBtn)))),
      gapField);
    el.setAttribute('aria-labelledby', `ll-song-h-${segId}`);
    nameEl.id = `ll-song-h-${segId}`;

    // canvas drawing
    function draw(seg) {
      const w = wave.clientWidth;
      if (!w) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const W = Math.round(w * dpr);
      const H = Math.round(WAVE_H * dpr);
      if (canvas.width !== W) canvas.width = W;
      if (canvas.height !== H) canvas.height = H;
      const g = canvas.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, WAVE_H);
      const cs = getComputedStyle(canvas);
      const accent = cs.getPropertyValue('--ll-accent').trim() || '#FFB44A';
      const dim = cs.getPropertyValue('--ll-line-strong').trim() || '#3A3D4E';
      const text3 = cs.getPropertyValue('--ll-text-3').trim() || '#9290A3';
      const dur = Math.max(1, seg.trackDuration);
      const peaks = seg.peaks || [];
      const pps = seg.peaksPerSec || 10;
      const bars = Math.max(1, Math.floor(w / 3));
      for (let k = 0; k < bars; k++) {
        const t0 = (k / bars) * dur;
        const t1 = ((k + 1) / bars) * dur;
        let v = 0.2;
        if (peaks.length) {
          const a = Math.floor(t0 * pps);
          const b = Math.max(a + 1, Math.ceil(t1 * pps));
          v = 0;
          for (let i = a; i < b && i < peaks.length; i++) if (peaks[i] > v) v = peaks[i];
        }
        const bh = Math.max(3, v * (WAVE_H - 28));
        const mid = (t0 + t1) / 2;
        g.fillStyle = mid >= seg.in && mid < seg.out ? accent : dim;
        g.globalAlpha = peaks.length ? 1 : (mid >= seg.in && mid < seg.out ? 0.55 : 0.5);
        g.fillRect(k * 3, (WAVE_H - bh) / 2 + 6, 2, bh);
      }
      g.globalAlpha = 1;
      const secs = (seg.sections || []).filter((s) => s.t > 0 && s.t < dur).sort((a, b) => a.t - b.t);
      g.font = `11px ${cs.fontFamily || 'sans-serif'}`;
      g.textBaseline = 'top';
      secs.forEach((s, i) => {
        const x = Math.round((s.t / dur) * w) + 0.5;
        g.strokeStyle = 'rgba(238,236,243,0.2)';
        g.lineWidth = 1;
        g.beginPath(); g.moveTo(x, 0); g.lineTo(x, WAVE_H); g.stroke();
        const nextX = i + 1 < secs.length ? (secs[i + 1].t / dur) * w : w;
        const label = s.name || '';
        if (x + 4 + g.measureText(label).width < nextX - 4) {
          g.fillStyle = text3;
          g.fillText(label, x + 4, 4);
        }
      });
    }

    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { const s = latest(); if (s) { drawSig = ''; paintWave(s); } }) : null;
    if (ro) ro.observe(wave);

    function paintWave(seg) {
      const dur = Math.max(1, seg.trackDuration);
      hIn.style.left = `${(seg.in / dur) * 100}%`;
      hOut.style.left = `${(seg.out / dur) * 100}%`;
      for (const [node, which] of [[hIn, 'in'], [hOut, 'out']]) {
        node.setAttribute('aria-valuemin', which === 'in' ? '0' : String(Math.min(maxPoint(seg), seg.in + gapOf(seg))));
        node.setAttribute('aria-valuemax', which === 'in' ? String(Math.max(0, seg.out - gapOf(seg))) : String(maxPoint(seg)));
        node.setAttribute('aria-valuenow', String(seg[which]));
        node.setAttribute('aria-valuetext', time.fmtClock(seg[which]));
      }
      const p = seg.peaks || [];
      const sig = [seg.in, seg.out, seg.trackDuration, p.length, p[Math.floor(p.length / 2)], p[p.length - 1], JSON.stringify(seg.sections)].join('|');
      if (sig !== drawSig) { drawSig = sig; draw(seg); }
    }

    function paintPlayhead() {
      const show = getShow(); const seg = latest(); const i = indexNow();
      if (!show || !seg || i < 0) return;
      const st = store.get();
      const s0 = model.segmentStarts(show)[i];
      const d = model.segmentDur(seg);
      const inside = st.playing === 'preview' && st.t >= s0 && st.t <= s0 + d;
      playhead.hidden = !inside;
      if (inside) playhead.style.left = `${((seg.in + (st.t - s0)) / Math.max(1, seg.trackDuration)) * 100}%`;
    }

    function paint(force) {
      const seg = latest();
      const i = indexNow();
      const n = getShow()?.segments.length ?? 0;
      if (!seg) return;
      numEl.textContent = String(i + 1);
      clear(nameEl);
      nameEl.appendChild(document.createTextNode(seg.title || `Song ${i + 1}`));
      if (seg.artist) nameEl.appendChild(h('small', null, seg.artist));
      upBtn2.disabled = i === 0;
      upBtn.disabled = i === n - 1;
      setValue(titleIn, seg.title, force);
      setValue(artistIn, seg.artist, force);
      if (force || !focused(linkIn)) { setValue(linkIn, seg.uri, true); paintLinkHint(seg.uri); }
      setValue(startIn, time.fmtClock(seg.in), force);
      setValue(endIn, time.fmtClock(seg.out), force);
      setValue(lenIn, time.fmtClock(seg.trackDuration), force);
      playsEl.textContent = `Plays ${time.fmtClock(model.segmentDur(seg))}`;
      setValue(bpmIn, round1(seg.bpm), force);
      setValue(offIn, round3(seg.beatOffset), force);
      if (!focused(barSel) || force) barSel.value = String(seg.beatsPerBar);
      gapField.hidden = i === 0;
      if (!focused(gapSel) || force) gapSel.value = seg.gapLook || 'blackout';
      paintSource();
      paintTest();
      paintSections(seg);
      secSummary.textContent = seg.sections.length ? `Sections (${seg.sections.length})` : 'Sections';
      paintWave(seg);
      paintPlayhead();
      paintListen();
      if (!ui.busy) paintStatus();
    }
    function paintAll(force) { paint(force); }

    // keep the playing line and Listen button current without rebuilding anything
    subs.push(store.subscribe(() => { paintPlayhead(); }, ['t']));
    subs.push(store.subscribe(() => { paintListen(); }, ['playing']));

    paintStatus();
    paintLinkHint('');

    return {
      el,
      sync: paint,
      paintTest,
      focusTitle: () => titleIn.focus(),
      destroy() {
        subs.forEach((u) => u());
        if (ro) ro.disconnect();
        if (listening === segId) { listening = null; }
      },
    };
  }

  // ------------------------------------------------------------ reconcile
  function render() {
    if (!alive) return;
    const show = getShow();
    if (!show) return;
    const segs = show.segments;
    const ids = new Set(segs.map((s) => s.id));
    for (const [id, c] of cards) {
      if (!ids.has(id)) { c.destroy(); c.el.remove(); cards.delete(id); }
    }
    segs.forEach((seg, i) => {
      let c = cards.get(seg.id);
      if (!c) { c = createCard(seg.id); cards.set(seg.id, c); }
      if (listEl.children[i] !== c.el) listEl.insertBefore(c.el, listEl.children[i] || null);
    });
    for (const c of cards.values()) c.sync(false);
    emptyEl.hidden = segs.length > 0;
    addRow.hidden = segs.length === 0;
    wholeCard.hidden = segs.length === 0;
    explainEl.hidden = segs.length < 2;
    paintStrip();
    paintSpeaker(false);
    if (pendingFocus && cards.has(pendingFocus)) {
      const c = cards.get(pendingFocus);
      pendingFocus = null;
      requestAnimationFrame(() => { c.el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); c.focusTitle(); });
    }
  }

  render();
  disposers.push(store.subscribe(render, ['show']));

  // speaker changes show up in "Use this length"
  disposers.push(api.onStates(() => {
    if (!alive) return;
    for (const c of cards.values()) c.paintTest();
    paintSpeaker(false);
  }));

  // stop the "Listen" preview at the end of its song
  disposers.push(store.subscribe((st) => {
    if (!listening) return;
    if (st.playing !== 'preview') { listening = null; return; }
    const show = st.show;
    const i = show.segments.findIndex((s) => s.id === listening);
    if (i < 0) { listening = null; return; }
    const end = model.segmentStarts(show)[i] + model.segmentDur(show.segments[i]);
    if (st.t >= end - 0.02) { listening = null; ctx.transport.pause(); }
  }, ['t']));

  return {
    destroy() {
      alive = false;
      if (store.get().playing === 'preview' && listening) ctx.transport.pause();
      disposers.forEach((u) => { try { u(); } catch { /* ignore */ } });
      for (const c of cards.values()) c.destroy();
      cards.clear();
    },
  };
}
