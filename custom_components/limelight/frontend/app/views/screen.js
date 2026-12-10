// Screen: the TV part of the show. Pick the TV (a Chromecast-type player), add videos (stored on
// Home Assistant like song files), and choose the waiting loop, the intro and the dark screen.
// The reveal videos are chosen on a Reveal marker in the Edit tab. See SPEC.md 6.9.

import { h, icon, clear, field, segmented } from '../ui.js';
import { fmtClock } from '../../core/time.js';

export const meta = { id: 'screen', title: 'Screen' };

export const styles = `
.ll-screen { display: flex; flex-direction: column; gap: 16px; max-width: 860px; }
.ll-screen .ll-card { display: flex; flex-direction: column; gap: 12px; }
.ll-screen-row { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 10px; }
.ll-screen-row > .ll-field { flex: 1 1 260px; }
.ll-screen-videos { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.ll-screen-video { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 10px 12px; border: 1px solid var(--ll-line); border-radius: 12px; background: var(--ll-raised); }
.ll-screen-video b { flex: 1 1 200px; min-width: 0; overflow-wrap: anywhere; }
.ll-screen-video .ll-mono { color: var(--ll-text-2); font-size: 13px; }
.ll-screen-steps { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 6px; color: var(--ll-text-2); }
`;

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
      h('h1', { class: 'll-h1' }, 'Screen'),
      h('p', { class: 'll-muted' }, 'What the TV shows before, during and after the light show. Videos play on the TV through its built-in Chromecast.')));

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
    page.appendChild(h('section', { class: 'll-card' },
      h('h2', { class: 'll-h2' }, 'Your TV'),
      field('TV', tvSel, 'Pick the TV\'s Chromecast. A TV can show up more than once; the cast one is the one that plays videos.'),
      h('div', { class: 'll-row' },
        h('button', { type: 'button', class: 'll-btn', disabled: !sc.player, onClick: () => tv('black', 'The TV is showing black.') }, 'Test: black screen'),
        h('button', { type: 'button', class: 'll-btn', disabled: !sc.player, onClick: () => tv('off', 'Closed the video on the TV.') }, icon('close', 16), 'Close the video on the TV'))));

    // videos
    const list = h('ul', { class: 'll-screen-videos' });
    for (const v of sc.videos) {
      list.appendChild(h('li', { class: 'll-screen-video' },
        icon('image', 18), h('b', null, v.label),
        h('span', { class: 'll-mono' }, Number.isFinite(v.duration) ? fmtClock(v.duration) : ''),
        h('button', { type: 'button', class: 'll-btn', disabled: !sc.player, onClick: () => tv(v.key, `Playing "${v.label}" on the TV.`) }, icon('play', 16), 'Play on the TV'),
        h('button', { type: 'button', class: 'll-btn ll-btn--icon ll-btn--danger', title: 'Remove', attrs: { 'aria-label': `Remove ${v.label}` }, onClick: () => removeVideo(v) }, icon('trash', 16))));
    }
    if (!sc.videos.length) list.appendChild(h('li', { class: 'll-muted' }, 'No videos yet.'));
    page.appendChild(h('section', { class: 'll-card' },
      h('h2', { class: 'll-h2' }, 'Videos'),
      h('p', { class: 'll-hint', style: 'margin:0' }, 'MP4 files play best. They are stored on Home Assistant, up to 300 MB each.'),
      list,
      h('div', null, h('button', { type: 'button', class: 'll-btn', disabled: !!uploading, onClick: () => fileIn.click() },
        icon('upload', 16), uploading ? `Adding ${uploading}...` : 'Add a video'))));

    // before, start, during
    page.appendChild(h('section', { class: 'll-card' },
      h('h2', { class: 'll-h2' }, 'Before the show'),
      h('div', { class: 'll-screen-row' },
        field('Waiting screen', videoSelect(sc.waiting, (k) => edit('Choose the waiting screen', (x) => { x.waiting = k; }), 'Nothing'),
          'Loops on the TV until you press Start. The Remote page has a button for it too.'),
        h('button', {
          type: 'button', class: 'll-btn', disabled: !sc.player || !sc.waiting,
          onClick: () => tv(sc.waiting, 'The waiting screen is on the TV.'),
        }, icon('play', 16), 'Show it now'))));
    page.appendChild(h('section', { class: 'll-card' },
      h('h2', { class: 'll-h2' }, 'When you press Start'),
      field('Intro video', videoSelect(sc.intro, (k) => edit('Choose the intro', (x) => { x.intro = k; }), 'None, start the song straight away'),
        'Plays once with its own sound (through the TV\'s speaker), then the song and lights begin. Starting from later in the show skips it.')));
    page.appendChild(h('section', { class: 'll-card' },
      h('h2', { class: 'll-h2' }, 'During the show'),
      field('The TV', segmented([
        { value: true, label: 'Dark' },
        { value: false, label: 'Leave it as it is' },
      ], !!sc.dark, (v) => edit('Change the TV during the show', (x) => { x.dark = v; })),
      'Dark plays a black video, which keeps an OLED screen fully off while the lights play.')));

    // the reveal
    page.appendChild(h('section', { class: 'll-card' },
      h('h2', { class: 'll-h2' }, 'The reveal'),
      h('ol', { class: 'll-screen-steps' },
        h('li', null, 'Add your answer videos above, for example "It\'s a girl" and "It\'s a boy".'),
        h('li', null, 'On the Edit tab, double-click the Home Assistant row, choose Reveal, and pick the right video for each answer.'),
        h('li', null, 'Place it about 3 seconds before the tree reveal: the TV takes a moment to start a video.')),
      h('p', { class: 'll-hint', style: 'margin:0' }, 'The TV only gets the answer when the reveal plays, the same as the lights. The answer video keeps looping until you close it.'),
      h('div', null, h('button', { type: 'button', class: 'll-btn', onClick: () => ctx.navigate('studio') }, 'Go to the Edit tab'))));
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
