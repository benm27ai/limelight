// The "Stage" tab: tell Limelight which Home Assistant devices are in the show,
// what each can do, and where each one is in the room.

import { h, icon, clear, field } from '../ui.js';
import { SPEEDS, FIXTURE_KINDS, newFixture, newGroup, entitiesOf, showEntities } from '../../core/model.js';
import { createStage, styles as stageStyles } from './stage.js';

export const meta = { id: 'lights', title: 'Stage' };

export const styles = `${stageStyles}
.ll-lights-page { max-width: 1280px; }
.ll-lights-head { margin-bottom: 18px; display: flex; flex-direction: column; gap: 6px; }
.ll-lights-cols { display: grid; gap: 16px; grid-template-columns: minmax(0, 1fr) 480px; align-items: start; margin-bottom: 16px; }
@container llapp (max-width: 960px) { .ll-lights-cols { grid-template-columns: minmax(0, 1fr); } }
.ll-lights-below { display: grid; gap: 16px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr)); align-items: start; }
.ll-lights-card-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 12px; }
.ll-lights-stagecard { display: flex; flex-direction: column; gap: 12px; }
.ll-lights-stagecard.is-placing .ll-stage { border-color: var(--ll-accent); box-shadow: 0 0 0 3px rgba(255,180,74,.25); }
.ll-lights-photobtns { display: flex; flex-wrap: wrap; gap: 8px; }
.ll-lights-stagewrap { position: relative; }
.ll-lights-placingnote { position: absolute; left: 10px; right: 10px; top: 10px; z-index: 2; pointer-events: none; background: rgba(21,23,31,.92); border-color: var(--ll-accent); color: var(--ll-text); }
.ll-lights-placingnote > .ll-icon { color: var(--ll-accent); }
.ll-lights-file { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }

.ll-lights-list { display: flex; flex-direction: column; }
.ll-lights-row { display: flex; flex-direction: column; gap: 8px; padding: 12px 0; border-top: 1px solid var(--ll-line); }
.ll-lights-row:first-child { border-top: 0; padding-top: 2px; }
.ll-lights-row.is-placing { background: rgba(255,180,74,.05); margin: 0 -10px; padding-left: 10px; padding-right: 10px; border-radius: 10px; }
.ll-lights-top { display: flex; align-items: flex-start; gap: 10px; }
.ll-lights-dot { flex: none; width: 28px; height: 28px; margin-top: 2px; border-radius: 50%; background: var(--ll-accent); color: var(--ll-on-accent);
  display: inline-flex; align-items: center; justify-content: center; font-family: var(--ll-mono); font-weight: 500; font-size: 13px; }
.ll-lights-id { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; }
.ll-lights-name { align-self: flex-start; max-width: 100%; min-height: 40px; margin: -6px 0 -10px -8px; padding: 0 8px; display: inline-flex; align-items: center; gap: 6px;
  border: 1px solid transparent; border-radius: 8px; background: transparent; color: var(--ll-text); font-weight: 700; font-size: 15px; cursor: text; }
.ll-lights-name:hover { background: var(--ll-raised); border-color: var(--ll-line-strong); }
.ll-lights-name span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ll-lights-rename { margin: -2px 0 -4px; }
.ll-lights-entity { font-size: 12px; color: var(--ll-text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ll-lights-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 4px; }
.ll-lights-chips:empty { display: none; }
.ll-lights-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.ll-lights-controls .ll-select { padding-left: 10px; padding-right: 28px; background-position: right 8px center; }
.ll-lights-kind { flex: 1 1 100px; min-width: 0; }
.ll-lights-speed { flex: 0 1 84px; min-width: 0; }
.ll-lights-controls .ll-btn { flex: none; padding: 0 10px; gap: 6px; font-size: 14px; }
.ll-lights-controls .ll-select { font-size: 14px; }
.ll-lights-listcard { padding-left: 14px; padding-right: 14px; }
.ll-lights-pair { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 170px), 1fr)); gap: 10px; }
.ll-lights-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.ll-lights-placing { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; color: var(--ll-accent); font-weight: 500; font-size: 14px; }
.ll-lights-sealednote { margin-bottom: 12px; flex-wrap: wrap; }
.ll-lights-sealednote .ll-btn { margin-top: 4px; }

.ll-lights-picker { display: flex; flex-direction: column; gap: 10px; padding: 14px; margin-bottom: 14px; background: var(--ll-bg); border: 1px solid var(--ll-line-strong); border-radius: 12px; }
.ll-lights-pickerlist { display: flex; flex-direction: column; max-height: 300px; overflow: auto; border: 1px solid var(--ll-line); border-radius: 10px; }
.ll-lights-opt { display: flex; align-items: center; gap: 12px; min-height: 48px; padding: 6px 12px; cursor: pointer; border-top: 1px solid var(--ll-line); }
.ll-lights-opt:first-child { border-top: 0; }
.ll-lights-opt:hover { background: var(--ll-raised); }
.ll-lights-opt input { width: 20px; height: 20px; flex: none; accent-color: var(--ll-accent); margin: 0; }
.ll-lights-opt-text { display: flex; flex-direction: column; min-width: 0; }
.ll-lights-opt-text b { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ll-lights-opt-text span { font-size: 12px; color: var(--ll-text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ll-lights-pickeractions { display: flex; flex-wrap: wrap; gap: 8px; }
.ll-lights-pickerempty { padding: 18px 14px; color: var(--ll-text-2); text-align: center; font-size: 14px; }

.ll-lights-groupchips { display: flex; flex-wrap: wrap; gap: 8px; margin: 12px 0; }
.ll-lights-groupchip { display: inline-flex; align-items: center; gap: 8px; min-height: 40px; padding: 0 14px; border-radius: 999px; cursor: pointer;
  background: var(--ll-raised); border: 1px solid var(--ll-line-strong); color: var(--ll-text); font-weight: 500; }
.ll-lights-groupchip:hover { border-color: #50546a; }
.ll-lights-groupchip.is-open { border-color: var(--ll-accent); color: var(--ll-accent); }
.ll-lights-groupchip small { font-family: var(--ll-mono); font-size: 12px; color: var(--ll-text-2); }
.ll-lights-groupeditor { display: flex; flex-direction: column; gap: 12px; padding: 14px; margin-top: 4px; background: var(--ll-bg); border: 1px solid var(--ll-line-strong); border-radius: 12px; }
.ll-lights-members { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 180px), 1fr)); gap: 2px 10px; border: 0; margin: 0; padding: 0; min-width: 0; }
.ll-lights-members legend { padding: 0; margin-bottom: 6px; font-size: 13px; font-weight: 500; color: var(--ll-text-2); }
.ll-lights-members .ll-lights-opt { border: 0; border-radius: 8px; padding: 4px 8px; }
.ll-lights-groupactions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: space-between; }
.ll-lights-quick { margin-top: 4px; }

.ll-lights-legend { display: flex; flex-direction: column; gap: 12px; margin-top: 12px; }
.ll-lights-legend-item { display: flex; align-items: flex-start; gap: 12px; }
.ll-lights-legend-item .ll-chip { min-width: 68px; justify-content: center; margin-top: 1px; }
.ll-lights-legend-item p { color: var(--ll-text-2); font-size: 14px; }
`;

const COLOR_MODES = new Set(['hs', 'xy', 'rgb', 'rgbw', 'rgbww']);
const FLASH_MS = 600;
const SPEED_IDS = ['fast', 'steady', 'slow'];

let srCounter = 0;
/** A select with a visually hidden but real label. */
function labelled(text, control) {
  const id = `ll-lights-sel${++srCounter}`;
  control.id = id;
  return [h('label', { class: 'll-lights-sr', for: id }, text), control];
}

function friendly(states, id) {
  return states?.[id]?.attributes?.friendly_name || id;
}

function guessKind(entityId, st) {
  if (entityId.startsWith('switch.')) return 'switch';
  const modes = st?.attributes?.supported_color_modes;
  return Array.isArray(modes) && modes.some((m) => COLOR_MODES.has(m)) ? 'rgb' : 'white';
}

/** Resize a chosen image to at most 1280 px wide and return a JPEG data URL. */
async function photoToDataUrl(file) {
  let bitmap = null;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    bitmap = null;
  }
  let src = bitmap;
  let objectUrl = null;
  if (!bitmap) {
    objectUrl = URL.createObjectURL(file);
    src = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('That file could not be read as a picture.'));
      img.src = objectUrl;
    });
  }
  try {
    const w0 = src.width || src.naturalWidth;
    const h0 = src.height || src.naturalHeight;
    if (!w0 || !h0) throw new Error('That picture has no size.');
    const scale = Math.min(1, 1280 / w0);
    const w = Math.max(1, Math.round(w0 * scale));
    const hh = Math.max(1, Math.round(h0 * scale));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = hh;
    const g = c.getContext('2d');
    g.fillStyle = '#000';
    g.fillRect(0, 0, w, hh);
    g.drawImage(src, 0, 0, w, hh);
    return c.toDataURL('image/jpeg', 0.8);
  } finally {
    if (bitmap && bitmap.close) bitmap.close();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

export function mount(root, ctx) {
  const { store, api } = ctx;
  let alive = true;
  let placingId = null;
  let pickerOpen = false;
  let pickerSearch = '';
  const pickerSel = new Set();
  let pickerSig = '';
  let groupEditId = null;
  let editorGroupSig = '';
  let renamingId = null;
  const rows = new Map(); // fixture id -> row
  const pendingFlash = new Set(); // {restore(), timer}
  const flashing = new Set();
  const disposers = [];

  const page = h('div', { class: 'll-page ll-lights-page' });
  root.appendChild(page);

  const show0 = () => store.get().show;

  if (!show0()) {
    page.appendChild(h('div', { class: 'll-empty' }, icon('image', 28),
      h('h2', { class: 'll-h2' }, 'Open a show first'),
      h('p', null, 'Pick a show on the Shows tab, then come back to place its lights.')));
    return { destroy() { page.remove(); } };
  }

  // ---------------------------------------------------------------- helpers
  const getStates = () => api.getStates() || {};

  function edit(fn, label) {
    store.update(fn, { label });
  }

  let lastMove = { id: null, at: 0 };
  function setPin(id, pin, label, isMove = false) {
    // Keyboard nudges in quick succession count as one undo step.
    const now = performance.now();
    const merge = isMove && lastMove.id === id && now - lastMove.at < 900;
    lastMove = isMove ? { id, at: now } : { id: null, at: 0 };
    store.update((s) => {
      const f = s.fixtures.find((x) => x.id === id);
      if (f) f.pin = { x: Math.min(1, Math.max(0, pin.x)), y: Math.min(1, Math.max(0, pin.y)) };
    }, { label, undo: !merge });
  }

  // ------------------------------------------------------------- stage card
  const stageHost = h('div');
  const placingNote = h('div', { class: 'll-note ll-lights-placingnote', hidden: true, role: 'status' });
  const stageWrap = h('div', { class: 'll-lights-stagewrap' }, stageHost, placingNote);
  const fileInput = h('input', {
    type: 'file', accept: 'image/*', class: 'll-lights-file', tabIndex: -1,
    attrs: { 'aria-label': 'Choose a photo of your room' },
  });
  const photoBtn = h('button', { type: 'button', class: 'll-btn', onClick: () => fileInput.click() }, icon('camera'), 'Add a room photo');
  const removePhotoBtn = h('button', { type: 'button', class: 'll-btn ll-btn--ghost', onClick: removePhoto }, icon('trash'), 'Remove photo');
  const stageCard = h('section', { class: 'll-card ll-lights-stagecard', attrs: { 'aria-labelledby': 'll-lights-stage-h' } },
    h('div', { class: 'll-lights-card-head', style: 'margin:0' },
      h('h2', { class: 'll-h2', id: 'll-lights-stage-h' }, 'Your room'),
      h('div', { class: 'll-lights-photobtns' }, photoBtn, removePhotoBtn, fileInput)),
    stageWrap,
    h('p', { class: 'll-hint' }, 'Drag a light to move it. With the keyboard, focus a light and use the arrow keys.'));

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) { ctx.toast('Please choose a picture file.', 'warn'); return; }
    try {
      const url = await photoToDataUrl(file);
      if (!alive) return;
      const had = !!show0()?.stage?.photo;
      edit((s) => { s.stage = { ...(s.stage || {}), photo: url }; }, had ? 'Change room photo' : 'Add room photo');
      ctx.toast('Room photo added.', 'ok');
    } catch (e) {
      console.warn(e);
      ctx.toast(e && e.message ? e.message : 'Could not use that picture.', 'error');
    }
  });

  function removePhoto() {
    edit((s) => { s.stage = { ...(s.stage || {}), photo: null }; }, 'Remove room photo');
  }

  function syncPhotoButtons() {
    const has = !!show0()?.stage?.photo;
    clear(photoBtn);
    photoBtn.append(icon('camera'), has ? 'Change photo' : 'Add a room photo');
    removePhotoBtn.hidden = !has;
  }

  // While editing, every placed light is softly lit so its pin is easy to see.
  const EDIT_GLOW = { on: true, color: '#FFD9A0', brightness: 0.35 };
  const editStates = () => {
    const m = new Map();
    for (const f of show0()?.fixtures || []) m.set(f.id, EDIT_GLOW);
    return m;
  };
  const stage = createStage(stageHost, ctx, {
    editable: true,
    getStates: editStates,
    onPinMove: (id, p) => setPin(id, p, 'Move light', true),
    onStageClick: (p) => {
      if (!placingId) return;
      const id = placingId;
      stopPlacing(false);
      setPin(id, p, 'Place light');
    },
    onPinClick: (id, pos) => {
      if (placingId && pos) { // a click that lands on another light's pin still places the light being placed
        const target = placingId;
        stopPlacing(false);
        setPin(target, pos, 'Place light');
        return;
      }
      const row = rows.get(id);
      if (row) {
        row.el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        row.nameBtn.focus({ preventScroll: true });
      }
    },
  });

  function startPlacing(id) {
    placingId = id;
    const f = show0().fixtures.find((x) => x.id === id);
    clear(placingNote);
    placingNote.append(icon('target'), `Click where ${f ? f.name : 'the light'} is in the photo.`);
    placingNote.hidden = false;
    stageCard.classList.add('is-placing');
    stageCard.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    syncRows();
  }

  function stopPlacing(sync = true) {
    placingId = null;
    placingNote.hidden = true;
    stageCard.classList.remove('is-placing');
    if (sync) syncRows();
  }

  // ------------------------------------------------------------ lights card
  const listEl = h('div', { class: 'll-lights-list' });
  const emptyEl = h('div', { class: 'll-empty', hidden: true },
    icon('bolt', 26),
    h('p', null, 'No lights in this show yet. Add the Home Assistant lights you want to use.'));
  const noteHost = h('div');
  const pickerHost = h('div');
  const addBtn = h('button', { type: 'button', class: 'll-btn ll-btn--primary', onClick: () => togglePicker(), attrs: { 'aria-expanded': 'false' } }, icon('plus'), 'Add lights');
  const lightsCard = h('section', { class: 'll-card ll-lights-listcard', attrs: { 'aria-labelledby': 'll-lights-h' } },
    h('div', { class: 'll-lights-card-head' },
      h('h2', { class: 'll-h2', id: 'll-lights-h' }, 'Lights'),
      addBtn),
    noteHost, pickerHost, listEl, emptyEl);

  // tree helper
  let treeNoteShown = null;
  function syncTreeNote() {
    const fixtures = show0().fixtures;
    const hasTree = fixtures.some((f) => /tree/i.test(f.name || ''));
    if (hasTree === treeNoteShown) return;
    treeNoteShown = hasTree;
    clear(noteHost);
    if (hasTree) return;
    noteHost.appendChild(h('div', { class: 'll-note ll-note--sealed ll-lights-sealednote' }, icon('lock'),
      h('div', null,
        h('div', null, 'The reveal needs a light that can change colour. Colour string lights work. So do two plain strings, one in each colour, on two smart plugs: add them as “Two plugs”.'),
        h('button', { type: 'button', class: 'll-btn', onClick: addTwoPlugTree }, icon('plus'), 'Add a two-plug tree'))));
  }

  function addTwoPlugTree() {
    const f = newFixture({ name: 'Tree', kind: 'pair', speed: 'fast' });
    edit((s) => { s.fixtures.push(f); }, 'Add tree');
    ctx.toast('Tree added. Pick its two plugs below.', 'ok');
  }

  // picker
  function candidates() {
    const states = getStates();
    const used = new Set(showEntities(show0()));
    return Object.keys(states)
      .filter((id) => (id.startsWith('light.') || id.startsWith('switch.')) && !used.has(id))
      .map((id) => ({ id, name: friendly(states, id), st: states[id] }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  const searchInput = h('input', {
    type: 'search', class: 'll-input', placeholder: 'Search by name', autocomplete: 'off',
    onInput: (e) => { pickerSearch = e.target.value; renderPickerList(true); },
  });
  const pickerList = h('div', { class: 'll-lights-pickerlist', role: 'group', attrs: { 'aria-label': 'Home Assistant devices' } });
  const pickerAdd = h('button', { type: 'button', class: 'll-btn ll-btn--primary', onClick: addSelected }, 'Add 0 lights');
  const pickerEl = h('div', { class: 'll-lights-picker' },
    field('Search Home Assistant devices', searchInput),
    pickerList,
    h('div', { class: 'll-lights-pickeractions' }, pickerAdd,
      h('button', { type: 'button', class: 'll-btn ll-btn--ghost', onClick: () => togglePicker(false) }, 'Cancel')));

  function updatePickerCount() {
    const n = pickerSel.size;
    pickerAdd.textContent = `Add ${n} ${n === 1 ? 'light' : 'lights'}`;
    pickerAdd.disabled = n === 0;
  }

  function renderPickerList(force) {
    const all = candidates();
    // drop selections that are gone
    for (const id of [...pickerSel]) if (!all.some((c) => c.id === id)) pickerSel.delete(id);
    const q = pickerSearch.trim().toLowerCase();
    const list = q ? all.filter((c) => c.name.toLowerCase().includes(q) || c.id.toLowerCase().includes(q)) : all;
    const sig = `${q}|${list.map((c) => c.id + c.name).join(',')}`;
    if (!force && sig === pickerSig) { updatePickerCount(); return; }
    pickerSig = sig;
    clear(pickerList);
    if (!list.length) {
      pickerList.appendChild(h('div', { class: 'll-lights-pickerempty' },
        all.length ? 'No devices match that search.' : 'No more lights or plugs found in Home Assistant.'));
    }
    for (const c of list) {
      const box = h('input', {
        type: 'checkbox', checked: pickerSel.has(c.id),
        onChange: (e) => { if (e.target.checked) pickerSel.add(c.id); else pickerSel.delete(c.id); updatePickerCount(); },
      });
      pickerList.appendChild(h('label', { class: 'll-lights-opt' }, box,
        h('span', { class: 'll-lights-opt-text' }, h('b', null, c.name), h('span', { class: 'll-mono' }, c.id))));
    }
    updatePickerCount();
  }

  function togglePicker(force) {
    pickerOpen = force === undefined ? !pickerOpen : force;
    addBtn.setAttribute('aria-expanded', String(pickerOpen));
    clear(pickerHost);
    if (pickerOpen) {
      pickerHost.appendChild(pickerEl);
      renderPickerList(true);
      searchInput.focus({ preventScroll: true });
    } else {
      pickerSel.clear();
      pickerSearch = '';
      searchInput.value = '';
    }
  }

  function addSelected() {
    const states = getStates();
    const ids = candidates().map((c) => c.id).filter((id) => pickerSel.has(id));
    if (!ids.length) return;
    const made = ids.map((id) => newFixture({
      name: states[id]?.attributes?.friendly_name || id,
      kind: guessKind(id, states[id]),
      entity: id,
      speed: 'fast',
    }));
    edit((s) => { for (const f of made) s.fixtures.push(f); }, `Add ${made.length} ${made.length === 1 ? 'light' : 'lights'}`);
    ctx.toast(`Added ${made.length} ${made.length === 1 ? 'light' : 'lights'}. Now place them on the photo.`, 'ok');
    togglePicker(false);
  }

  // ------------------------------------------------------------ light rows
  function missing(id) {
    const st = getStates()[id];
    return !st || st.state === 'unavailable';
  }

  function plugOptions(current) {
    const states = getStates();
    const ids = Object.keys(states).filter((id) => id.startsWith('switch.') || id.startsWith('light.'));
    if (current && !ids.includes(current)) ids.push(current);
    ids.sort((a, b) => friendly(states, a).localeCompare(friendly(states, b)));
    return ids.map((id) => ({ id, label: `${friendly(states, id)} (${id})` }));
  }

  function createRow(id) {
    const row = { id };
    const dot = h('span', { class: 'll-lights-dot', attrs: { 'aria-hidden': 'true' } });
    row.dot = dot;
    row.nameBtn = h('button', {
      type: 'button', class: 'll-lights-name', title: 'Click to rename',
      onClick: () => startRename(id),
    }, h('span'));
    row.nameWrap = h('div');
    row.entityEl = h('div', { class: 'll-lights-entity ll-mono' });
    row.removeBtn = h('button', { type: 'button', class: 'll-btn ll-btn--icon ll-btn--ghost', style: 'margin-top:-2px', onClick: () => removeLight(id) }, icon('trash'));
    row.chips = h('div', { class: 'll-lights-chips' });

    row.kindSel = h('select', { class: 'll-select ll-lights-kind', title: 'What kind of light', onChange: (e) => setKind(id, e.target.value) },
      FIXTURE_KINDS.map((k) => h('option', { value: k.id }, k.name)));
    row.speedSel = h('select', { class: 'll-select ll-lights-speed', title: 'How fast it reacts', onChange: (e) => setSpeed(id, e.target.value) },
      SPEED_IDS.map((k) => h('option', { value: k }, SPEEDS[k].label)));
    row.kindLabel = labelled('Kind', row.kindSel);
    row.speedLabel = labelled('Speed', row.speedSel);

    row.selA = h('select', { class: 'll-select', onChange: (e) => setPlug(id, 'entityA', e.target.value) });
    row.selB = h('select', { class: 'll-select', onChange: (e) => setPlug(id, 'entityB', e.target.value) });
    row.fieldA = field('Plug for Pink', row.selA);
    row.fieldB = field('Plug for Blue', row.selB);
    row.pairControls = h('div', { class: 'll-lights-pair' }, row.fieldA, row.fieldB);

    row.flashBtn = h('button', { type: 'button', class: 'll-btn', onClick: () => flash(id) }, icon('bolt'), 'Flash');
    row.placeBtn = h('button', { type: 'button', class: 'll-btn', onClick: () => (placingId === id ? stopPlacing() : startPlacing(id)) });
    row.placingMsg = h('div', { class: 'll-lights-placing', hidden: true }, icon('target'), 'Now click where it is in the photo');
    

    row.el = h('article', { class: 'll-lights-row', dataset: { fixture: id } },
      h('div', { class: 'll-lights-top' }, dot,
        h('div', { class: 'll-lights-id' }, row.nameWrap, row.entityEl, row.chips),
        row.removeBtn),
      h('div', { class: 'll-lights-controls' }, row.kindLabel, row.kindSel, row.speedLabel, row.speedSel, row.flashBtn, row.placeBtn),
      row.pairControls,
      row.placingMsg);
    row.nameWrap.appendChild(row.nameBtn);
    row.optSig = { a: '', b: '' };
    return row;
  }

  function fillPlugSelect(sel, current) {
    const opts = plugOptions(current);
    const sig = `${current}|${opts.map((o) => o.id + o.label).join(';')}`;
    if (sel.dataset.sig !== sig) {
      sel.dataset.sig = sig;
      clear(sel);
      sel.appendChild(h('option', { value: '' }, 'Choose a plug or light'));
      for (const o of opts) sel.appendChild(h('option', { value: o.id }, o.label));
    }
    sel.value = current || '';
  }

  function updateRow(row, f, index) {
    const s = show0();
    row.dot.textContent = String(index + 1);
    if (renamingId !== f.id) {
      row.nameBtn.firstChild.textContent = f.name || 'Light';
      row.nameBtn.setAttribute('aria-label', `${f.name || 'Light'}. Click to rename.`);
    }
    const isPair = f.kind === 'pair';
    row.entityEl.textContent = isPair
      ? [f.entityA, f.entityB].filter(Boolean).join(' + ') || 'No plugs chosen yet'
      : f.entity || 'No device chosen yet';
    row.removeBtn.setAttribute('aria-label', `Remove ${f.name || 'light'}`);
    row.removeBtn.title = 'Remove light';
    row.kindSel.value = f.kind;
    row.speedSel.value = f.speed;
    row.pairControls.hidden = !isPair;
    if (isPair) {
      row.fieldA.firstChild.textContent = `Plug for ${s.reveal.a.name}`;
      row.fieldB.firstChild.textContent = `Plug for ${s.reveal.b.name}`;
      fillPlugSelect(row.selA, f.entityA || '');
      fillPlugSelect(row.selB, f.entityB || '');
    }
    // chips
    clear(row.chips);
    const ents = entitiesOf(f);
    if (!ents.length) row.chips.appendChild(h('span', { class: 'll-chip ll-chip--warn' }, icon('alert', 14), isPair ? 'Pick two plugs' : 'No device chosen'));
    else if (ents.some(missing)) row.chips.appendChild(h('span', { class: 'll-chip ll-chip--warn' }, icon('alert', 14), 'Not answering'));
    if (!f.pin) row.chips.appendChild(h('span', { class: 'll-chip' }, 'Not placed yet'));
    // actions
    const placing = placingId === f.id;
    row.el.classList.toggle('is-placing', placing);
    row.placingMsg.hidden = !placing;
    clear(row.placeBtn);
    row.placeBtn.append(icon('target'), placing ? 'Cancel' : 'Place on photo');
    row.placeBtn.setAttribute('aria-label', placing ? `Cancel placing ${f.name}` : `Place ${f.name} on photo`);
    row.flashBtn.setAttribute('aria-label', `Flash ${f.name}`);
    row.flashBtn.disabled = flashing.has(f.id) || !ents.length;
  }

  function syncRows() {
    if (!alive) return;
    const fixtures = show0().fixtures;
    const keep = new Set(fixtures.map((f) => f.id));
    for (const [id, row] of rows) {
      if (!keep.has(id)) { row.el.remove(); rows.delete(id); if (placingId === id) stopPlacing(false); }
    }
    fixtures.forEach((f, i) => {
      let row = rows.get(f.id);
      if (!row) { row = createRow(f.id); rows.set(f.id, row); }
      updateRow(row, f, i);
      if (listEl.children[i] !== row.el) listEl.insertBefore(row.el, listEl.children[i] || null);
    });
    emptyEl.hidden = fixtures.length > 0;
    listEl.hidden = fixtures.length === 0;
  }

  // rename
  function startRename(id) {
    const row = rows.get(id);
    const f = show0().fixtures.find((x) => x.id === id);
    if (!row || !f || renamingId === id) return;
    renamingId = id;
    let done = false;
    const input = h('input', {
      type: 'text', class: 'll-input ll-lights-rename', value: f.name, maxLength: 60,
      attrs: { 'aria-label': 'Light name' },
    });
    const finish = (commit) => {
      if (done) return;
      done = true;
      renamingId = null;
      const v = input.value.trim();
      row.nameWrap.replaceChildren(row.nameBtn);
      if (commit && v && v !== f.name) edit((s) => { const x = s.fixtures.find((y) => y.id === id); if (x) x.name = v; }, 'Rename light');
      else syncRows();
      if (commit) row.nameBtn.focus({ preventScroll: true });
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); row.nameBtn.focus({ preventScroll: true }); }
    });
    input.addEventListener('blur', () => finish(true));
    row.nameWrap.replaceChildren(input);
    input.focus();
    input.select();
  }

  function setKind(id, kind) {
    edit((s) => {
      const f = s.fixtures.find((x) => x.id === id);
      if (!f) return;
      f.kind = kind;
      if (kind !== 'pair' && !f.entity && f.entityA) f.entity = f.entityA;
    }, 'Change light kind');
  }

  function setSpeed(id, speed) {
    edit((s) => {
      const f = s.fixtures.find((x) => x.id === id);
      if (!f) return;
      const edited = f.leadMs !== SPEEDS[f.speed]?.defaultLeadMs;
      f.speed = speed;
      if (!edited) f.leadMs = SPEEDS[speed].defaultLeadMs;
    }, 'Change light speed');
  }

  function setPlug(id, key, value) {
    edit((s) => { const f = s.fixtures.find((x) => x.id === id); if (f) f[key] = value || null; }, 'Choose plug');
  }

  async function removeLight(id) {
    const f = show0().fixtures.find((x) => x.id === id);
    if (!f) return;
    const used = show0().tracks.filter((t) => t.target.type === 'fixture' && t.target.id === id && t.clips.length).length;
    const msg = used
      ? `Remove ${f.name}? Its timeline track will be removed too.`
      : `Remove ${f.name} from this show?`;
    if (!(await ctx.confirm(msg, 'Remove'))) return;
    if (!alive) return;
    edit((s) => {
      s.fixtures = s.fixtures.filter((x) => x.id !== id);
      for (const g of s.groups) g.fixtureIds = g.fixtureIds.filter((x) => x !== id);
      s.tracks = s.tracks.filter((t) => !(t.target.type === 'fixture' && t.target.id === id));
    }, 'Remove light');
    ctx.toast(`${f.name} removed.`, 'ok');
  }

  // flash
  async function flash(id) {
    const f = show0().fixtures.find((x) => x.id === id);
    if (!f || flashing.has(id)) return;
    const ents = entitiesOf(f);
    if (!ents.length) { ctx.toast('Pick a device for this light first.', 'warn'); return; }
    if (ents.every(missing)) { ctx.toast(`${f.name} is not answering in Home Assistant.`, 'warn'); return; }
    const states = getStates();
    const before = ents.map((e) => {
      const st = states[e];
      const a = st?.attributes || {};
      const temp = a.color_mode === 'color_temp' && a.color_temp_kelvin ? a.color_temp_kelvin : null;
      return { e, on: st?.state === 'on', brightness: a.brightness ?? null, temp, rgb: !temp && Array.isArray(a.rgb_color) ? a.rgb_color.slice(0, 3) : null };
    });
    flashing.add(id);
    const row = rows.get(id);
    if (row) row.flashBtn.disabled = true;
    const entry = { timer: 0 };
    const restore = () => {
      clearTimeout(entry.timer);
      pendingFlash.delete(entry);
      flashing.delete(id);
      for (const b of before) {
        const domain = b.e.split('.')[0];
        if (b.on) {
          const data = { entity_id: b.e };
          if (domain === 'light') {
            if (b.brightness != null) data.brightness = b.brightness;
            if (b.rgb) data.rgb_color = b.rgb;
            if (b.temp) data.color_temp_kelvin = b.temp;
          }
          Promise.resolve(api.callService(domain, 'turn_on', data)).catch(() => {});
        } else {
          Promise.resolve(api.callService(domain, 'turn_off', { entity_id: b.e })).catch(() => {});
        }
      }
      if (alive) { const r = rows.get(id); if (r) r.flashBtn.disabled = false; }
    };
    entry.restore = restore;
    pendingFlash.add(entry);
    try {
      await Promise.all(before.filter((b) => !missing(b.e)).map((b) => {
        const domain = b.e.split('.')[0];
        const data = { entity_id: b.e };
        if (domain === 'light') {
          data.brightness = 255;
          if (f.kind === 'rgb') data.rgb_color = [255, 255, 255];
        }
        return api.callService(domain, 'turn_on', data);
      }));
    } catch (e) {
      console.warn(e);
      ctx.toast(`Could not flash ${f.name}.`, 'error');
    }
    entry.timer = setTimeout(restore, FLASH_MS);
  }

  // ------------------------------------------------------------- groups card
  const chipsEl = h('div', { class: 'll-lights-groupchips' });
  const quickHost = h('div', { class: 'll-lights-quick' });
  const editorHost = h('div');
  const groupsCard = h('section', { class: 'll-card', attrs: { 'aria-labelledby': 'll-lights-g' } },
    h('div', { class: 'll-lights-card-head', style: 'margin-bottom:4px' },
      h('h2', { class: 'll-h2', id: 'll-lights-g' }, 'Groups'),
      h('button', { type: 'button', class: 'll-btn', onClick: newGroupClick }, icon('plus'), 'New group')),
    h('p', { class: 'll-muted' }, 'Program a group once and every light in it follows.'),
    chipsEl, quickHost, editorHost);

  let editor = null; // {id, el, nameInput, members: Map(fixtureId -> checkbox), memberBox}

  function newGroupClick() {
    const s = show0();
    let n = s.groups.length + 1;
    while (s.groups.some((g) => g.name === `Group ${n}`)) n++;
    const g = newGroup({ name: `Group ${n}` });
    groupEditId = g.id;
    edit((d) => { d.groups.push(g); }, 'New group');
    openEditorFocus();
  }

  function makeAllGroup() {
    const s = show0();
    let name = 'All lights';
    if (s.groups.some((g) => g.name === name)) name = 'Every light';
    const g = newGroup({ name, fixtureIds: s.fixtures.map((f) => f.id) });
    edit((d) => { d.groups.push(g); }, 'Make a group with every light');
    ctx.toast(`Group "${name}" made.`, 'ok');
  }

  function openEditorFocus() {
    syncGroups();
    if (editor) editor.nameInput.focus({ preventScroll: true });
    if (editor) editor.el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function toggleGroup(id) {
    groupEditId = groupEditId === id ? null : id;
    syncGroups();
  }

  async function deleteGroup(id) {
    const s = show0();
    const g = s.groups.find((x) => x.id === id);
    if (!g) return;
    const tracks = s.tracks.filter((t) => t.target.type === 'group' && t.target.id === id).length;
    const msg = tracks ? `Delete the group ${g.name}? Its timeline track will be removed too.` : `Delete the group ${g.name}?`;
    if (!(await ctx.confirm(msg, 'Delete'))) return;
    if (!alive) return;
    groupEditId = null;
    edit((d) => {
      d.groups = d.groups.filter((x) => x.id !== id);
      d.tracks = d.tracks.filter((t) => !(t.target.type === 'group' && t.target.id === id));
    }, 'Delete group');
  }

  function buildEditor(g) {
    const s = show0();
    const members = new Map();
    const nameInput = h('input', {
      type: 'text', class: 'll-input', value: g.name, maxLength: 60,
      onChange: (e) => {
        const v = e.target.value.trim();
        if (!v) { e.target.value = show0().groups.find((x) => x.id === g.id)?.name || ''; return; }
        edit((d) => { const x = d.groups.find((y) => y.id === g.id); if (x) x.name = v; }, 'Rename group');
      },
    });
    const memberBox = h('fieldset', { class: 'll-lights-members' }, h('legend', null, 'Lights in this group'));
    for (const f of s.fixtures) {
      const cb = h('input', {
        type: 'checkbox',
        onChange: (e) => {
          const on = e.target.checked;
          edit((d) => {
            const x = d.groups.find((y) => y.id === g.id);
            if (!x) return;
            x.fixtureIds = x.fixtureIds.filter((i) => i !== f.id);
            if (on) x.fixtureIds.push(f.id);
            // keep the lights in show order
            x.fixtureIds.sort((a, b) => d.fixtures.findIndex((q) => q.id === a) - d.fixtures.findIndex((q) => q.id === b));
          }, 'Change group members');
        },
      });
      members.set(f.id, cb);
      memberBox.appendChild(h('label', { class: 'll-lights-opt' }, cb, h('span', { class: 'll-lights-opt-text' }, h('b', { dataset: { name: f.id } }, f.name))));
    }
    if (!s.fixtures.length) memberBox.appendChild(h('p', { class: 'll-hint' }, 'Add some lights first.'));
    const el = h('div', { class: 'll-lights-groupeditor' },
      field('Group name', nameInput),
      memberBox,
      h('div', { class: 'll-lights-groupactions' },
        h('button', { type: 'button', class: 'll-btn ll-btn--danger', onClick: () => deleteGroup(g.id) }, icon('trash'), 'Delete group'),
        h('button', { type: 'button', class: 'll-btn', onClick: () => toggleGroup(g.id) }, icon('check'), 'Done')));
    return { id: g.id, el, nameInput, members, memberBox };
  }

  function syncGroups() {
    if (!alive) return;
    const s = show0();
    // chips
    clear(chipsEl);
    if (!s.groups.length) chipsEl.appendChild(h('p', { class: 'll-hint' }, 'No groups yet.'));
    for (const g of s.groups) {
      const n = g.fixtureIds.filter((id) => s.fixtures.some((f) => f.id === id)).length;
      chipsEl.appendChild(h('button', {
        type: 'button', class: `ll-lights-groupchip${groupEditId === g.id ? ' is-open' : ''}`,
        attrs: { 'aria-expanded': String(groupEditId === g.id) }, onClick: () => toggleGroup(g.id),
      }, g.name, h('small', null, `${n} ${n === 1 ? 'light' : 'lights'}`)));
    }
    // quick action
    clear(quickHost);
    const all = s.fixtures.length >= 2 && !s.groups.some((g) => s.fixtures.every((f) => g.fixtureIds.includes(f.id)));
    if (all) quickHost.appendChild(h('button', { type: 'button', class: 'll-btn', onClick: makeAllGroup }, icon('plus'), 'Make a group with every light'));
    // editor
    const g = groupEditId ? s.groups.find((x) => x.id === groupEditId) : null;
    if (!g) {
      groupEditId = null;
      editor = null;
      editorGroupSig = '';
      clear(editorHost);
      return;
    }
    const sig = `${g.id}|${s.fixtures.map((f) => f.id).join(',')}`;
    if (!editor || editor.id !== g.id || sig !== editorGroupSig) {
      editor = buildEditor(g);
      editorGroupSig = sig;
      clear(editorHost);
      editorHost.appendChild(editor.el);
    }
    if (root.activeElement !== editor.nameInput && editor.nameInput.value !== g.name) editor.nameInput.value = g.name;
    for (const f of s.fixtures) {
      const cb = editor.members.get(f.id);
      if (cb) cb.checked = g.fixtureIds.includes(f.id);
      const label = editor.memberBox.querySelector(`[data-name="${CSS.escape(f.id)}"]`);
      if (label && label.textContent !== f.name) label.textContent = f.name;
    }
  }

  // ------------------------------------------------------------ legend card
  const legendCard = h('section', { class: 'll-card', attrs: { 'aria-labelledby': 'll-lights-lg' } },
    h('h2', { class: 'll-h2', id: 'll-lights-lg' }, 'How fast each light reacts'),
    h('div', { class: 'll-lights-legend' },
      legendItem('fast', 'Keeps up with the beat. Pulses, chases, twinkles.'),
      legendItem('steady', 'Good for a colour change on the bar. No rapid pulses.'),
      legendItem('slow', 'Answers through the cloud. Fades and holds only.')));

  function legendItem(speed, text) {
    return h('div', { class: 'll-lights-legend-item' },
      h('span', { class: `ll-chip ll-chip--${speed}` }, SPEEDS[speed].label),
      h('p', null, text));
  }

  // ------------------------------------------------------------------- page
  page.append(
    h('header', { class: 'll-lights-head' },
      h('h1', { class: 'll-h1' }, 'Show Limelight where the lights are'),
      h('p', { class: 'll-muted' }, 'Choose the Home Assistant devices in your show, say what each one can do, and pin it on a photo of your room.')),
    h('div', { class: 'll-lights-cols' }, stageCard, lightsCard),
    h('div', { class: 'll-lights-below' }, groupsCard, legendCard));

  function syncAll() {
    syncPhotoButtons();
    syncTreeNote();
    syncRows();
    syncGroups();
    if (pickerOpen) renderPickerList(false);
  }
  syncAll();

  disposers.push(store.subscribe((state, changed) => {
    if (changed.has('show')) {
      if (!state.show) return;
      syncAll();
    }
  }, ['show']));
  disposers.push(api.onStates(() => {
    if (!alive) return;
    syncRows();
    if (pickerOpen) renderPickerList(false);
  }));

  return {
    destroy() {
      alive = false;
      for (const d of disposers) { try { d(); } catch { /* ignore */ } }
      // never leave a light on because the screen was closed mid flash
      for (const entry of [...pendingFlash]) entry.restore();
      stage.destroy();
      page.remove();
    },
  };
}
