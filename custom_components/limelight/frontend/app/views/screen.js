// Screen: the TV part of the show. Pick the TV (a Chromecast-type player), add videos (stored on
// Home Assistant like song files), and choose the waiting loop, the intro and the dark screen.
// The reveal videos are chosen on a Reveal marker on the Timeline. See SPEC.md 6.9.

import { h, icon, clear, field, segmented } from '../ui.js';
import { fmtClock } from '../../core/time.js';

export const meta = { id: 'screen', title: 'TV' };

export const styles = `
.ll-screen { display: flex; flex-direction: column; gap: 26px; }
.ll-screen .ll-card { display: flex; flex-direction: column; gap: 12px; }
.ll-screen-tv { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 10px 12px; }
.ll-screen-tv > .ll-field { flex: 1 1 320px; }
.ll-screen-steps4 { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 230px), 1fr)); }
.ll-screen-step { display: flex; flex-direction: column; gap: 10px; padding: 14px; border-radius: var(--ll-radius); background: var(--ll-panel); min-width: 0; }
.ll-screen-when { font-size: 10.5px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--ll-text-3); }
.ll-screen-thumb { position: relative; aspect-ratio: 16 / 9; display: grid; place-items: center; border-radius: 10px; box-shadow: inset 0 0 0 1px rgba(255,255,255,.06); color: #636366; }
.ll-screen-step h3 { font-size: 15px; font-weight: 600; }
.ll-screen-step .ll-hint { margin-top: -6px; }
.ll-screen-step .ll-select, .ll-screen-step .ll-seg { background: var(--ll-raised); }
.ll-screen-step .ll-seg { display: flex; }
.ll-screen-step .ll-seg-btn { flex: 1 1 0; white-space: normal; }
.ll-screen-step > .ll-btn { margin-top: auto; }
.ll-screen-videos { list-style: none; margin: 0; padding: 0; display: grid; gap: 12px; grid-template-columns: repeat(auto-fill, minmax(min(100%, 200px), 1fr)); }
.ll-screen-video { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.ll-screen-video .ll-screen-thumb { color: #F5F5F7; }
.ll-screen-video b { font-size: 13.5px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ll-screen-vmeta { display: flex; align-items: center; gap: 4px; margin-top: -4px; font-size: 12px; color: var(--ll-text-3); font-variant-numeric: tabular-nums; }
.ll-screen-vmeta > span { flex: 1; }
.ll-screen-vmeta .ll-btn { min-height: 30px; width: 30px; }
.ll-screen-add { aspect-ratio: 16 / 9; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; border-radius: 10px; border: 1.5px dashed var(--ll-line-strong); background: transparent; color: var(--ll-text-2); font-size: 13px; cursor: pointer; }
.ll-screen-add:hover { color: var(--ll-text); border-color: var(--ll-text-3); }
.ll-screen-add[disabled] { opacity: .5; cursor: progress; }
.ll-screen-steps { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 4px; color: var(--ll-text-2); font-size: 13px; }
`;

const THUMB_DARK = 'linear-gradient(180deg, #121215, #0B0B0C)';
/** A small TV picture for a video: soft glow, the same every time for the same video. */
function videoThumb(key) {
  let n = 0;
  for (const ch of String(key)) n = (n * 31 + ch.charCodeAt(0)) >>> 0;
  const x = 35 + (n % 30);
  return `radial-gradient(circle at ${x}% 50%, rgba(245,245,247,.55) 0 6%, rgba(245,245,247,.12) 16%, rgba(245,245,247,0) 34%), linear-gradient(180deg, #17151C, #0B0A0E)`;
}

/** Length of a video file in seconds, read by the browser, or null. */
function videoDuration(file) {
  return new Promise((resolve) => {
    let url = '';
    try {
      const v = document.createElement('video');
      v.preload = 'metadata';
      url = URL.createObjectURL(file);
      const done = (d) => { try { URL.revokeObjectURL(url); } catch { /* ignore */ } resolve(d); };
      v.onloadedmetadata = () => done(Number.isFinite(v.duration) ? v.duration : null);
      v.onerror = () => done(null);
      setTimeout(() => done(null), 8000);
      v.src = url;
    } catch {
      resolve(null);
    }
  });
}

const baseName = (name) => String(name || 'Video').replace(/\.[a-z0-9]+$/i, '').trim() || 'Video';

export function mount(root, ctx) {
  const { store, api } = ctx;
  let alive = true;
  let uploading = '';
  const page = h('div', { class: 'll-page ll-screen' });
  root.appendChild(page);
  const fileIn = h('input', {
    type: 'file', hidden: true, accept: 'video/mp4,video/quicktime,video/webm,.mp4,.m4v,.mov,.webm',
    onChange: (e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) addVideo(f); },
  });
  root.appendChild(fileIn);

  const show = () => store.get().show;
  const screen = () => show()?.screen || {};
  const edit = (label, fn) => store.update((d) => { fn(d.screen); }, { label });

  /** Run limelight.screen on the show's TV. */
  async function tv(video, okText) {
    const player = screen().player;
    if (!player) { ctx.toast('Pick your TV first.', 'warn'); return; }
    try {
      await api.callService('limelight', 'screen', { entity_id: player, video });
      if (okText) ctx.toast(okText, 'ok');
    } catch (e) {
      ctx.toast((e && e.message) || 'The TV did not take it.', 'error');
    }
  }

  async function addVideo(file) {
    if (uploading) return;
    uploading = file.name;
    render();
    try {
      const [duration, res] = await Promise.all([videoDuration(file), api.uploadAudio(file, { name: file.name })]);
      const video = { key: res.key, label: baseName(file.name), duration };
      edit('Add video', (sc) => { sc.videos.push(video); });
      await ctx.saveNow?.();
      ctx.toast(`Added "${video.label}".`, 'ok');
    } catch (e) {
      ctx.toast((e && e.message) || 'Could not add the video.', 'error');
    } finally {
      uploading = '';
      if (alive) render();
    }
  }

  async function removeVideo(v) {
    const sc = screen();
    const used = [sc.waiting === v.key && 'the waiting screen', sc.intro === v.key && 'the intro'].filter(Boolean);
    const ok = await ctx.confirm(used.length
      ? `Remove "${v.label}"? It is used for ${used.join(' and ')}, which will be left empty.`
      : `Remove "${v.label}" from this show?`, 'Remove');
    if (!ok) return;
    edit('Remove video', (s) => {
      s.videos = s.videos.filter((x) => x.key !== v.key);
      if (s.waiting === v.key) s.waiting = null;
      if (s.intro === v.key) s.intro = null;
    });
  }

  function videoSelect(current, onPick, emptyLabel) {
    const sel = h('select', { class: 'll-select', onChange: (e) => onPick(e.target.value || null) },
      h('option', { value: '' }, emptyLabel),
      (screen().videos || []).map((v) => h('option', { value: v.key }, v.label)));
    sel.value = current || '';
    return sel;
  }

  function render() {
    if (!alive) return;
    const s = show();
    clear(page);
    if (!s) return;
    const sc = s.screen;
    const states = api.getStates();
    page.appendChild(h('div', null,
      h('h1', { class: 'll-h1' }, 'TV'),
      h('p', { class: 'll-lead' }, 'What the TV shows before, during and after the light show. Videos play through its built-in Chromecast.')));

    // the TV
    const players = Object.entries(states)
      .filter(([id]) => id.startsWith('media_player.') && id !== s.speaker)
      .map(([id, st]) => ({ id, name: st.attributes?.friendly_name || id, off: st.state === 'unavailable' }))
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    const tvSel = h('select', {
      class: 'll-select', onChange: (e) => edit('Pick the TV', (x) => { x.player = e.target.value || null; }),
    }, h('option', { value: '' }, 'No TV'),
    players.map((p) => h('option', { value: p.id }, `${p.name} (${p.id})${p.off ? ', not answering' : ''}`)));
    if (sc.player && !players.some((p) => p.id === sc.player)) tvSel.appendChild(h('option', { value: sc.player }, `${sc.player} (not found)`));
    tvSel.value = sc.player || '';
    const section = (title, ...kids) => h('section', { class: 'll-section' },
      h('div', { class: 'll-section-head' }, h('h2', { class: 'll-section-title' }, title)), ...kids);
    const wrap = h('div', { class: 'll-screen' });
    page.appendChild(wrap);
    wrap.appendChild(section('Your TV', h('div', { class: 'll-card' },
      h('div', { class: 'll-screen-tv' },
        field('Plays on', tvSel, 'Pick the TV\'s Chromecast. A TV can show up more than once; the cast one plays videos.'),
        h('button', { type: 'button', class: 'll-btn', disabled: !sc.player, onClick: () => tv('black', 'The TV is showing black.') }, 'Test with a black screen'),
        h('button', { type: 'button', class: 'll-btn', disabled: !sc.player, onClick: () => tv('off', 'Closed the video on the TV.') }, icon('close', 16), 'Close the video')))));

    // what the TV shows, in order
    const step = (when, thumb, title, hint, ...kids) => h('div', { class: 'll-screen-step' },
      h('span', { class: 'll-screen-when' }, when),
      thumb,
      h('h3', null, title),
      hint ? h('p', { class: 'll-hint' }, hint) : null,
      ...kids);
    const thumbOf = (key, iconName) => h('div', { class: 'll-screen-thumb', style: { background: key ? videoThumb(key) : THUMB_DARK } },
      key ? null : icon(iconName, 22));
    const waitingSel = videoSelect(sc.waiting, (k) => edit('Choose the waiting screen', (x) => { x.waiting = k; }), 'Nothing');
    waitingSel.setAttribute('aria-label', 'Waiting screen');
    const introSel = videoSelect(sc.intro, (k) => edit('Choose the intro', (x) => { x.intro = k; }), 'None, start the song straight away');
    introSel.setAttribute('aria-label', 'Intro video');
    const darkSeg = segmented([
      { value: true, label: 'Dark' },
      { value: false, label: 'Leave it' },
    ], !!sc.dark, (v) => edit('Change the TV during the show', (x) => { x.dark = v; }));
    darkSeg.setAttribute('aria-label', 'The TV during the show');
    wrap.appendChild(section('What the TV shows', h('div', { class: 'll-screen-steps4' },
      step('1 · Before the show', thumbOf(sc.waiting, 'tv'), 'Waiting screen', 'Loops until you press Start.',
        waitingSel,
        h('button', { type: 'button', class: 'll-btn', disabled: !sc.player || !sc.waiting, onClick: () => tv(sc.waiting, 'The waiting screen is on the TV.') }, icon('play', 15), 'Show it now')),
      step('2 · When you press Start', thumbOf(sc.intro, 'close'), 'Intro video', 'Plays once with its own sound, then the music starts.',
        introSel),
      step('3 · During the show', thumbOf(null, 'moon'), sc.dark ? 'Dark' : 'Left as it is', sc.dark ? 'A black video keeps an OLED fully off.' : 'Whatever is on the TV stays on.',
        darkSeg),
      step('4 · The reveal', h('div', { class: 'll-screen-thumb', style: { background: THUMB_DARK, color: 'var(--ll-accent)' } }, icon('lock', 22)), 'Answer video',
        'Plays the one that matches the sealed answer. Set it on the Timeline, about 3 seconds before the tree.',
        h('button', { type: 'button', class: 'll-btn', onClick: () => ctx.navigate('studio') }, 'Go to the Timeline')))));

    // videos
    const list = h('ul', { class: 'll-screen-videos' });
    for (const v of sc.videos) {
      list.appendChild(h('li', { class: 'll-screen-video' },
        h('div', { class: 'll-screen-thumb', style: { background: videoThumb(v.key) } }),
        h('b', { title: v.label }, v.label),
        h('div', { class: 'll-screen-vmeta' },
          h('span', null, Number.isFinite(v.duration) ? fmtClock(v.duration) : ''),
          h('button', { type: 'button', class: 'll-btn ll-btn--ghost ll-btn--icon', disabled: !sc.player, title: 'Play on the TV', attrs: { 'aria-label': `Play ${v.label} on the TV` }, onClick: () => tv(v.key, `Playing "${v.label}" on the TV.`) }, icon('play', 15)),
          h('button', { type: 'button', class: 'll-btn ll-btn--ghost ll-btn--icon ll-btn--danger', title: 'Remove', attrs: { 'aria-label': `Remove ${v.label}` }, onClick: () => removeVideo(v) }, icon('trash', 15)))));
    }
    list.appendChild(h('li', null, h('button', { type: 'button', class: 'll-screen-add', disabled: !!uploading, onClick: () => fileIn.click() },
      icon(uploading ? 'upload' : 'plus', 18), uploading ? `Adding ${uploading}...` : 'Add a video')));
    wrap.appendChild(section('Videos', list,
      h('p', { class: 'll-footnote' }, 'MP4 files play best. Up to 300 MB each, kept on Home Assistant. The TV only gets the answer when the reveal plays, and the answer video keeps looping until you close it.')));
  }

  const unsub = store.subscribe(() => render(), ['show']);
  render();
  return {
    destroy() {
      alive = false;
      unsub();
      fileIn.remove();
    },
  };
}
