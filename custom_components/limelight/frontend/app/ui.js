// Small DOM helpers shared by every view. See SPEC.md section 6.5.

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Create an element.
 * props: { class, style (string|object), dataset, attrs, on<Event>: fn, ...direct properties }
 * children: nodes, strings, numbers, arrays; null/undefined/false are ignored.
 * @returns {HTMLElement}
 */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  let selectValue;
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value == null) continue;
      if (key === 'class' || key === 'className') {
        el.className = Array.isArray(value) ? value.filter(Boolean).join(' ') : String(value);
      } else if (key === 'style') {
        if (typeof value === 'string') el.style.cssText = value;
        else {
          for (const [k, v] of Object.entries(value)) {
            if (v == null) continue;
            if (k.startsWith('--')) el.style.setProperty(k, String(v));
            else el.style[k] = v;
          }
        }
      } else if (key === 'dataset') {
        Object.assign(el.dataset, value);
      } else if (key === 'attrs') {
        for (const [k, v] of Object.entries(value)) {
          if (v == null || v === false) continue;
          el.setAttribute(k, v === true ? '' : String(v));
        }
      } else if (/^on[A-Z]/.test(key) && typeof value === 'function') {
        el.addEventListener(key.slice(2).toLowerCase(), value);
      } else if (key === 'for') {
        el.htmlFor = value;
      } else if (key === 'value' && tag === 'select') {
        selectValue = value;
      } else if (key in el) {
        el[key] = value;
      } else {
        el.setAttribute(key, String(value));
      }
    }
  }
  appendChildren(el, children);
  if (selectValue !== undefined) el.value = selectValue;
  return el;
}

function appendChildren(el, children) {
  for (const child of children) {
    if (child == null || child === false || child === true) continue;
    if (Array.isArray(child)) appendChildren(el, child);
    else if (child instanceof Node) el.appendChild(child);
    else el.appendChild(document.createTextNode(String(child)));
  }
}

/** Remove all children of an element. */
export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

// ---------------------------------------------------------------------- icons
// Each icon is a list of [tag, attributes]. Stroke-only, 24x24.
const ICONS = {
  play: [['path', { d: 'M7 4.5v15l12-7.5z' }]],
  pause: [['path', { d: 'M8 5v14' }], ['path', { d: 'M16 5v14' }]],
  stop: [['rect', { x: 6, y: 6, width: 12, height: 12, rx: 2 }]],
  plus: [['path', { d: 'M12 5v14' }], ['path', { d: 'M5 12h14' }]],
  trash: [['path', { d: 'M4 7h16' }], ['path', { d: 'M9 7V4h6v3' }], ['path', { d: 'M6 7l1 13h10l1-13' }], ['path', { d: 'M10 11v6' }], ['path', { d: 'M14 11v6' }]],
  copy: [['rect', { x: 9, y: 9, width: 11, height: 11, rx: 2 }], ['path', { d: 'M5 15V6a2 2 0 0 1 2-2h9' }]],
  undo: [['path', { d: 'M9 14L4 9l5-5' }], ['path', { d: 'M4 9h10a6 6 0 0 1 0 12h-3' }]],
  redo: [['path', { d: 'M15 14l5-5-5-5' }], ['path', { d: 'M20 9H10a6 6 0 0 0 0 12h3' }]],
  lock: [['rect', { x: 5, y: 11, width: 14, height: 9, rx: 2 }], ['path', { d: 'M8 11V8a4 4 0 0 1 8 0v3' }]],
  unlock: [['rect', { x: 5, y: 11, width: 14, height: 9, rx: 2 }], ['path', { d: 'M8 11V8a4 4 0 0 1 7.5-2' }]],
  music: [['path', { d: 'M9 18V5l11-2v13' }], ['circle', { cx: 6, cy: 18, r: 3 }], ['circle', { cx: 17, cy: 16, r: 3 }]],
  speaker: [['rect', { x: 6, y: 3, width: 12, height: 18, rx: 2 }], ['circle', { cx: 12, cy: 15, r: 3 }], ['path', { d: 'M12 7.5v.01' }]],
  mic: [['rect', { x: 9, y: 3, width: 6, height: 11, rx: 3 }], ['path', { d: 'M5 11a7 7 0 0 0 14 0' }], ['path', { d: 'M12 18v3' }]],
  camera: [['path', { d: 'M4 8h3l2-3h6l2 3h3v11H4z' }], ['circle', { cx: 12, cy: 13, r: 3.5 }]],
  check: [['path', { d: 'M5 12.5l4.5 4.5L19 7' }]],
  alert: [['path', { d: 'M12 4L2.5 20h19z' }], ['path', { d: 'M12 10v4.5' }], ['path', { d: 'M12 17.5v.01' }]],
  info: [['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'M12 11v6' }], ['path', { d: 'M12 7.5v.01' }]],
  link: [['path', { d: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1' }], ['path', { d: 'M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1' }]],
  bolt: [['path', { d: 'M13 3L5 13.5h6L10 21l8-10.5h-6z' }]],
  chevronDown: [['path', { d: 'M6 9l6 6 6-6' }]],
  chevronLeft: [['path', { d: 'M15 6l-6 6 6 6' }]],
  chevronRight: [['path', { d: 'M9 6l6 6-6 6' }]],
  zoomIn: [['circle', { cx: 11, cy: 11, r: 6.5 }], ['path', { d: 'M20 20l-4.2-4.2' }], ['path', { d: 'M11 8.5v5' }], ['path', { d: 'M8.5 11h5' }]],
  zoomOut: [['circle', { cx: 11, cy: 11, r: 6.5 }], ['path', { d: 'M20 20l-4.2-4.2' }], ['path', { d: 'M8.5 11h5' }]],
  sun: [['circle', { cx: 12, cy: 12, r: 4 }], ['path', { d: 'M12 2.5V5' }], ['path', { d: 'M12 19v2.5' }], ['path', { d: 'M2.5 12H5' }], ['path', { d: 'M19 12h2.5' }], ['path', { d: 'M5.3 5.3l1.8 1.8' }], ['path', { d: 'M16.9 16.9l1.8 1.8' }], ['path', { d: 'M18.7 5.3l-1.8 1.8' }], ['path', { d: 'M7.1 16.9l-1.8 1.8' }]],
  grip: [['path', { d: 'M9 6v.01' }], ['path', { d: 'M15 6v.01' }], ['path', { d: 'M9 12v.01' }], ['path', { d: 'M15 12v.01' }], ['path', { d: 'M9 18v.01' }], ['path', { d: 'M15 18v.01' }]],
  close: [['path', { d: 'M6 6l12 12' }], ['path', { d: 'M18 6L6 18' }]],
  image: [['rect', { x: 3, y: 4, width: 18, height: 16, rx: 2 }], ['circle', { cx: 9, cy: 10, r: 1.8 }], ['path', { d: 'M21 16l-5-5-8 9' }]],
  upload: [['path', { d: 'M12 16V4' }], ['path', { d: 'M7 9l5-5 5 5' }], ['path', { d: 'M4 16v4h16v-4' }]],
  download: [['path', { d: 'M12 4v12' }], ['path', { d: 'M7 11l5 5 5-5' }], ['path', { d: 'M4 16v4h16v-4' }]],
  history: [['path', { d: 'M3 12a9 9 0 1 0 3-6.7' }], ['path', { d: 'M3 4v4h4' }], ['path', { d: 'M12 8v4l3 2' }]],
  target: [['circle', { cx: 12, cy: 12, r: 9 }], ['circle', { cx: 12, cy: 12, r: 4.5 }], ['path', { d: 'M12 12v.01' }]],
  clock: [['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'M12 7v5l3 2' }]],
  // Side rail and timeline icons (redesign, 0.7.0)
  shows: [['rect', { x: 3.5, y: 3.5, width: 7, height: 7, rx: 1.5 }], ['rect', { x: 13.5, y: 3.5, width: 7, height: 7, rx: 1.5 }], ['rect', { x: 3.5, y: 13.5, width: 7, height: 7, rx: 1.5 }], ['rect', { x: 13.5, y: 13.5, width: 7, height: 7, rx: 1.5 }]],
  bulb: [['path', { d: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.8.8 1 1.5 1 2.5h6c0-1 .2-1.7 1-2.5A6 6 0 0 0 12 3z' }]],
  tv: [['path', { d: 'M3 6h18v11H3z' }], ['path', { d: 'M8 21h8M12 17v4' }]],
  sparkles: [['path', { d: 'M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8z' }], ['path', { d: 'M19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z' }]],
  timeline: [['path', { d: 'M3 6h10M16 6h5M3 12h18M3 18h7M13 18h8' }]],
  repeat: [['path', { d: 'M17 2l4 4-4 4' }], ['path', { d: 'M3 11V9a3 3 0 0 1 3-3h15' }], ['path', { d: 'M7 22l-4-4 4-4' }], ['path', { d: 'M21 13v2a3 3 0 0 1-3 3H3' }]],
  phone: [['rect', { x: 7, y: 3, width: 10, height: 18, rx: 1.5 }], ['path', { d: 'M11 18h2' }]],
  layers: [['path', { d: 'M12 3l9 5-9 5-9-5z' }], ['path', { d: 'M3 13l9 5 9-5' }]],
  wave: [['path', { d: 'M3 12h2M7 8v8M11 5v14M15 9v6M19 11v2' }]],
  home: [['path', { d: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z' }]],
  cloud: [['path', { d: 'M7 18a5 5 0 0 1-.5-9.97A6 6 0 0 1 18 9a4.5 4.5 0 0 1 0 9z' }], ['path', { d: 'M9.5 13.2l2 2 3.6-3.6' }]],
  moon: [['path', { d: 'M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z' }]],
  hold: [['path', { d: 'M4 12h16' }]],
  fade: [['path', { d: 'M4 18L20 6' }]],
  pulse: [['path', { d: 'M3 12h4l2-6 4 12 2-6h6' }]],
  twinkle: [['path', { d: 'M12 3v5M12 16v5M3 12h5M16 12h5M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6' }]],
  chase: [['path', { d: 'M3 12h3M10.5 12h3M18 12h3' }]],
  rainbow: [['path', { d: 'M3 17a9 9 0 0 1 18 0' }], ['path', { d: 'M7 17a5 5 0 0 1 10 0' }]],
  magnet: [['path', { d: 'M6 4v7a6 6 0 0 0 12 0V4' }], ['path', { d: 'M6 8h3M15 8h3' }], ['path', { d: 'M9 4v7a3 3 0 0 0 6 0V4' }]],
  flag: [['path', { d: 'M5 21V4' }], ['path', { d: 'M5 4h11l-2 4 2 4H5' }]],
  search: [['circle', { cx: 11, cy: 11, r: 7 }], ['path', { d: 'M20 20l-4-4' }]],
  more: [['path', { d: 'M5 12h.01M12 12h.01M19 12h.01' }]],
  minusCircle: [['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'M8 12h8' }]],
  plusCircle: [['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'M8 12h8M12 8v8' }]],
  playCircle: [['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'M10 8.5l5.5 3.5-5.5 3.5z' }]],
  minus: [['path', { d: 'M5 12h14' }]],
};

/** Inline stroke icon, 24x24 viewBox, hidden from screen readers. */
export function icon(name, size = 18) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.classList.add('ll-icon');
  for (const [tag, attrs] of ICONS[name] || ICONS.info) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    svg.appendChild(node);
  }
  return svg;
}

// --------------------------------------------------------------------- fields

let fieldCounter = 0;

/** A label, a control and an optional hint, wired together. */
export function field(label, control, hint) {
  const n = ++fieldCounter;
  const labelId = `llf-l${n}`;
  const hintId = `llf-h${n}`;
  const isInput = control.matches && control.matches('input,select,textarea');
  const target = isInput ? control : control.querySelector && control.querySelector('input,select,textarea');
  const labelEl = h('label', { class: 'll-label', id: labelId }, label);
  const hintEl = hint ? h('div', { class: 'll-hint', id: hintId }, hint) : null;
  const wrap = h('div', { class: 'll-field' }, labelEl, control, hintEl);
  if (target) {
    if (!target.id) target.id = `llf-c${n}`;
    labelEl.htmlFor = target.id;
    if (hintEl) target.setAttribute('aria-describedby', hintId);
  } else {
    wrap.setAttribute('role', 'group');
    wrap.setAttribute('aria-labelledby', labelId);
    if (hintEl) wrap.setAttribute('aria-describedby', hintId);
  }
  return wrap;
}

/**
 * Segmented control (radio group). Returns the element; call el.setValue(v) to change it from code.
 * @param {{value:any,label:string}[]} options
 */
export function segmented(options, value, onChange) {
  let current = value;
  const buttons = options.map((opt) =>
    h('button', {
      type: 'button',
      role: 'radio',
      class: 'll-seg-btn',
      dataset: { value: String(opt.value) },
      onClick: () => select(opt.value, true),
    }, opt.label));
  const el = h('div', { class: 'll-seg', role: 'radiogroup' }, buttons);
  function paint() {
    options.forEach((opt, i) => {
      const on = opt.value === current;
      buttons[i].setAttribute('aria-checked', String(on));
      buttons[i].classList.toggle('is-on', on);
      buttons[i].tabIndex = on || (current === undefined && i === 0) ? 0 : -1;
    });
  }
  function select(v, fire) {
    if (v === current) return;
    current = v;
    paint();
    if (fire && onChange) onChange(v);
  }
  el.addEventListener('keydown', (e) => {
    const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!dir) return;
    e.preventDefault();
    const i = options.findIndex((o) => o.value === current);
    const next = options[(i + dir + options.length) % options.length];
    select(next.value, true);
    buttons[options.indexOf(next)].focus();
  });
  el.setValue = (v) => select(v, false);
  paint();
  return el;
}

/**
 * A color swatch. '$reveal' draws a striped violet swatch with a lock.
 * With onClick it is a button, without it a plain element.
 */
export function swatch(color, { size = 28, selected = false, label, onClick } = {}) {
  const isReveal = color === '$reveal';
  const props = {
    class: `ll-swatch${isReveal ? ' ll-swatch--reveal' : ''}${selected ? ' is-selected' : ''}`,
    style: { '--sw': `${size}px`, ...(isReveal ? {} : { background: color }) },
    title: label || (isReveal ? 'Sealed reveal color' : color),
  };
  if (onClick) {
    return h('button', {
      ...props, type: 'button', onClick, 'aria-pressed': String(!!selected),
      attrs: { 'aria-label': label || (isReveal ? 'Sealed reveal color' : color) },
    }, isReveal ? icon('lock', Math.round(size * 0.5)) : null);
  }
  return h('span', { ...props, attrs: { role: 'img', 'aria-label': label || (isReveal ? 'Sealed reveal color' : color) } },
    isReveal ? icon('lock', Math.round(size * 0.5)) : null);
}

/**
 * Palette swatches plus a native color input. Returns the element with setValue(v).
 */
export function colorPicker(value, palette, onChange, { allowReveal = false } = {}) {
  let current = value;
  const norm = (c) => String(c || '').toLowerCase();
  const wrap = h('div', { class: 'll-colorpicker', role: 'group', attrs: { 'aria-label': 'Color' } });
  const native = h('input', {
    type: 'color', class: 'll-colorinput', title: 'Pick any color', attrs: { 'aria-label': 'Custom color' },
    value: /^#[0-9a-f]{6}$/i.test(current) ? current : '#ffffff',
    onInput: (e) => { current = e.target.value.toUpperCase(); paint(); onChange(current); },
  });
  function paint() {
    wrap.textContent = '';
    for (const c of palette || []) {
      wrap.appendChild(swatch(c, { selected: norm(c) === norm(current), onClick: () => { current = c; paint(); onChange(c); } }));
    }
    if (allowReveal) {
      wrap.appendChild(swatch('$reveal', { selected: current === '$reveal', label: 'Sealed reveal color', onClick: () => { current = '$reveal'; paint(); onChange('$reveal'); } }));
    }
    if (/^#[0-9a-f]{6}$/i.test(current)) native.value = current;
    wrap.appendChild(native);
  }
  wrap.setValue = (v) => { current = v; paint(); };
  paint();
  return wrap;
}

/** Range input. onInput receives a number. */
export function slider(value, { min = 0, max = 1, step = 0.01 } = {}, onInput) {
  return h('input', {
    type: 'range', class: 'll-slider', min, max, step, value,
    onInput: (e) => onInput && onInput(Number(e.target.value)),
  });
}
