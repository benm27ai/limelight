// Base styles for the whole app. Injected once into the shadow root.
// Tokens come from SPEC.md section 6.6. The look: a black frame with rounded
// panels floating on it, grouped lists like Apple's Settings, one soft lime
// accent, white for the main button, and the Mac's own font.

export const baseStyles = `
:host {
  --ll-frame: #09090A;
  --ll-bg: #161618;
  --ll-panel: #1F1F22;
  --ll-raised: #2C2C30;
  --ll-raised-2: #3A3A3F;
  --ll-line: #2C2C30;
  --ll-line-strong: #3A3A3F;
  --ll-text: #F5F5F7;
  --ll-text-2: #AEAEB2;
  --ll-text-3: #8E8E93;
  --ll-accent: #E6F39C;
  --ll-on-accent: #0B0B0C;
  --ll-primary: #F5F5F7;
  --ll-on-primary: #0B0B0C;
  --ll-select: #5A5A5F;
  --ll-ok: #7EE0A1;
  --ll-warn: #FFC64A;
  --ll-bad: #FF9F8F;
  --ll-sealed: #E6F39C;
  --ll-font: -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Inter', system-ui, sans-serif;
  --ll-display: -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Inter', system-ui, sans-serif;
  --ll-mono: ui-monospace, 'SF Mono', Menlo, monospace;
  --ll-radius: 14px;
  --ll-radius-panel: 20px;
  --ll-radius-ctl: 10px;
  --ll-radius-clip: 9px;
  display: block;
  height: 100%;
  background: var(--ll-frame);
  color: var(--ll-text);
  font-family: var(--ll-font);
  font-size: 14px;
  line-height: 1.4;
  -webkit-font-smoothing: antialiased;
  -webkit-text-size-adjust: 100%;
  text-size-adjust: 100%;
}
*, *::before, *::after { box-sizing: border-box; }
* { scrollbar-width: thin; scrollbar-color: var(--ll-line-strong) transparent; }
button, input, select, textarea { font: inherit; color: inherit; }
:focus { outline: none; }
:focus-visible { outline: 2px solid var(--ll-accent); outline-offset: 2px; }
[hidden] { display: none !important; }
h1, h2, h3, p { margin: 0; }
svg.ll-icon { flex: none; display: block; }

/* ----- buttons ----- */
.ll-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  min-height: 38px; padding: 0 16px;
  border: 1px solid transparent; border-radius: var(--ll-radius-ctl);
  background: var(--ll-raised); color: var(--ll-text);
  font-weight: 500; line-height: 1.2; text-decoration: none; white-space: nowrap;
  cursor: pointer; user-select: none; -webkit-tap-highlight-color: transparent;
  transition: background .12s, border-color .12s, color .12s, transform .06s;
}
.ll-btn:hover { background: var(--ll-raised-2); }
.ll-btn:active { transform: translateY(1px); }
.ll-btn[disabled], .ll-btn[aria-disabled="true"] { opacity: .4; cursor: not-allowed; pointer-events: none; }
.ll-btn--primary { background: var(--ll-primary); color: var(--ll-on-primary); font-weight: 600; }
.ll-btn--primary:hover { background: #FFFFFF; }
.ll-btn--accent { background: var(--ll-accent); color: var(--ll-on-accent); font-weight: 600; }
.ll-btn--accent:hover { background: #EFF8B8; }
.ll-btn--outline { background: transparent; border-color: var(--ll-line-strong); font-weight: 600; }
.ll-btn--outline:hover { background: var(--ll-panel); }
.ll-btn--ghost { background: transparent; color: var(--ll-text-2); }
.ll-btn--ghost:hover { background: var(--ll-raised); color: var(--ll-text); }
.ll-btn--danger { color: var(--ll-bad); }
.ll-btn--danger:hover { background: rgba(255,159,143,.14); }
.ll-btn--icon { width: 38px; padding: 0; }
.ll-btn--lg { min-height: 46px; padding: 0 20px; font-size: 15px; border-radius: 12px; }

/* ----- form controls ----- */
.ll-input, .ll-select, .ll-textarea {
  width: 100%; min-height: 40px; padding: 0 12px;
  background: var(--ll-panel); color: var(--ll-text);
  border: 1px solid transparent; border-radius: var(--ll-radius-ctl);
  transition: border-color .12s, background .12s, box-shadow .12s;
}
.ll-card .ll-input, .ll-card .ll-select, .ll-card .ll-textarea,
.ll-group .ll-input, .ll-group .ll-select, .ll-group .ll-textarea { background: var(--ll-bg); }
.ll-textarea { padding: 10px 12px; min-height: 84px; resize: vertical; }
.ll-input::placeholder, .ll-textarea::placeholder { color: var(--ll-text-3); }
.ll-input:hover, .ll-select:hover, .ll-textarea:hover { border-color: var(--ll-line-strong); }
.ll-input:focus-visible, .ll-select:focus-visible, .ll-textarea:focus-visible { outline: none; border-color: var(--ll-accent); box-shadow: 0 0 0 3px rgba(230,243,156,.22); }
.ll-input[disabled], .ll-select[disabled], .ll-textarea[disabled] { opacity: .5; cursor: not-allowed; }
.ll-input[aria-invalid="true"] { border-color: var(--ll-bad); }
.ll-select {
  appearance: none; -webkit-appearance: none; padding-right: 34px; cursor: pointer;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23AEAEB2' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M8 9l4-4 4 4M8 15l4 4 4-4'/%3E%3C/svg%3E");
  background-repeat: no-repeat; background-position: right 10px center; background-size: 15px;
  color-scheme: dark;
}
.ll-select option { background: var(--ll-panel); color: var(--ll-text); }
input[type="number"].ll-input { font-variant-numeric: tabular-nums; }
.ll-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.ll-label { font-size: 13px; font-weight: 500; color: var(--ll-text-2); }
.ll-hint { font-size: 12.5px; color: var(--ll-text-3); }
.ll-slider { width: 100%; min-height: 36px; accent-color: var(--ll-primary); background: transparent; cursor: pointer; margin: 0; }
.ll-colorinput {
  width: 40px; height: 40px; padding: 3px; cursor: pointer;
  background: var(--ll-bg); border: 1px solid var(--ll-line-strong); border-radius: 50%;
}
.ll-colorinput::-webkit-color-swatch-wrapper { padding: 0; }
.ll-colorinput::-webkit-color-swatch { border: none; border-radius: 50%; }
.ll-colorinput::-moz-color-swatch { border: none; border-radius: 50%; }
.ll-colorpicker { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
input[type="checkbox"] { accent-color: var(--ll-accent); width: 18px; height: 18px; }

/* ----- switch (an Apple-style on/off) ----- */
.ll-switch {
  position: relative; flex: none; width: 48px; height: 28px; padding: 0;
  border: none; border-radius: 999px; background: var(--ll-raised-2); cursor: pointer;
  transition: background .15s;
}
.ll-switch::after {
  content: ''; position: absolute; top: 3px; left: 3px; width: 22px; height: 22px;
  border-radius: 50%; background: #FFFFFF; box-shadow: 0 1px 3px rgba(0,0,0,.35);
  transition: transform .18s ease;
}
.ll-switch[aria-checked="true"] { background: var(--ll-accent); }
.ll-switch[aria-checked="true"]::after { transform: translateX(20px); background: var(--ll-on-accent); }
.ll-switch[disabled] { opacity: .4; cursor: not-allowed; }

/* ----- swatch ----- */
.ll-swatch {
  --sw: 28px;
  position: relative; display: inline-flex; align-items: center; justify-content: center; flex: none;
  width: var(--sw); height: var(--sw); padding: 0; border-radius: 50%;
  border: 3px solid var(--ll-bg); background: #888; color: #fff; cursor: default;
  box-shadow: 0 0 0 1px var(--ll-line-strong);
}
button.ll-swatch { cursor: pointer; transition: transform .1s, box-shadow .12s; }
button.ll-swatch:hover { transform: scale(1.08); }
.ll-swatch.is-selected { box-shadow: 0 0 0 2px var(--ll-primary); }
.ll-swatch--reveal { background: repeating-linear-gradient(45deg, #F5F5F7 0 4px, #8E8E93 4px 8px); color: #0B0B0C; }

/* ----- layout ----- */
.ll-row { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
.ll-col { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.ll-grid { display: grid; gap: 14px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr)); }
.ll-page { width: 100%; max-width: 1160px; margin: 0 auto; padding: 8px 28px 56px; }
@media (max-width: 600px) { .ll-page { padding: 4px 14px 40px; } }
.ll-card { background: var(--ll-panel); border: none; border-radius: var(--ll-radius); padding: 18px; min-width: 0; }
.ll-h1 { font-family: var(--ll-display); font-weight: 700; font-size: 34px; line-height: 1.2; letter-spacing: -.025em; }
.ll-h2 { font-family: var(--ll-display); font-weight: 600; font-size: 19px; line-height: 1.25; letter-spacing: -.015em; }
.ll-lead { font-size: 15px; color: var(--ll-text-3); margin-top: 6px; }
.ll-mono { font-family: var(--ll-mono); }
.ll-num { font-variant-numeric: tabular-nums; }
.ll-muted { color: var(--ll-text-2); }
.ll-empty {
  display: flex; flex-direction: column; align-items: center; gap: 12px; text-align: center;
  padding: 40px 20px; border: 1.5px dashed var(--ll-line-strong); border-radius: var(--ll-radius);
  color: var(--ll-text-2);
}

/* ----- page head, sections and grouped lists ----- */
.ll-head { display: flex; align-items: flex-end; gap: 16px; flex-wrap: wrap; }
.ll-head-text { flex: 1 1 360px; min-width: 0; }
.ll-head-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.ll-section { display: flex; flex-direction: column; min-width: 0; }
.ll-section-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; margin: 0 16px 8px; }
.ll-section-title { font-size: 11.5px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--ll-text-3); }
.ll-section-aside { font-size: 12.5px; color: var(--ll-text-3); }
.ll-footnote { margin: 8px 16px 0; font-size: 12.5px; color: var(--ll-text-3); }
.ll-group { background: var(--ll-panel); border-radius: var(--ll-radius); overflow: hidden; min-width: 0; }
.ll-group-row {
  display: flex; align-items: center; gap: 14px; min-height: 52px; padding: 8px 16px;
  color: var(--ll-text); font-size: 15px; text-decoration: none; min-width: 0;
}
.ll-group-row + .ll-group-row, .ll-group > * + .ll-group-row { box-shadow: inset 0 1px 0 var(--ll-line); }
.ll-group-row > .ll-grow { flex: 1; min-width: 0; }
.ll-group-row .ll-value { color: var(--ll-text-3); }
.ll-group-row .ll-sub { display: block; font-size: 12.5px; color: var(--ll-text-3); }
button.ll-group-row { width: 100%; border: none; background: transparent; text-align: left; cursor: pointer; }
button.ll-group-row:hover, a.ll-group-row:hover { background: rgba(255,255,255,.03); }
.ll-group-row--action { color: var(--ll-accent); }
.ll-split { display: flex; flex-wrap: wrap; gap: 24px; align-items: flex-start; }
.ll-split-main { flex: 1 1 520px; min-width: 0; display: flex; flex-direction: column; gap: 24px; }
.ll-split-side { flex: 0 1 420px; min-width: 0; display: flex; flex-direction: column; gap: 24px; }
@media (max-width: 900px) { .ll-split-side { flex-basis: 100%; } }

/* ----- segmented control ----- */
.ll-seg {
  display: inline-flex; padding: 3px; gap: 2px; max-width: 100%;
  background: var(--ll-panel); border: none; border-radius: var(--ll-radius-ctl);
}
.ll-card .ll-seg, .ll-group .ll-seg { background: var(--ll-raised); }
.ll-seg-btn {
  min-height: 30px; padding: 0 13px; border: 0; border-radius: 8px; background: transparent;
  color: var(--ll-text-2); font-weight: 500; font-size: 13.5px; cursor: pointer; white-space: nowrap;
  transition: background .12s, color .12s;
}
.ll-seg-btn:hover { color: var(--ll-text); }
.ll-seg-btn.is-on { background: var(--ll-select); color: var(--ll-text); font-weight: 600; box-shadow: 0 1px 2px rgba(0,0,0,.3); }
.ll-seg-btn[disabled] { opacity: .4; cursor: not-allowed; }

/* ----- chips and notes ----- */
.ll-chip {
  display: inline-flex; align-items: center; gap: 6px; padding: 2px 10px; min-height: 24px;
  border-radius: 999px; font-size: 12.5px; font-weight: 500; white-space: nowrap;
  background: var(--ll-raised); border: none; color: var(--ll-text-2);
}
.ll-chip--fast { color: var(--ll-ok); }
.ll-chip--steady { color: var(--ll-text); }
.ll-chip--slow { color: var(--ll-warn); }
.ll-chip--warn { color: var(--ll-warn); background: rgba(255,198,74,.12); }
.ll-chip--sealed { color: var(--ll-on-accent); background: var(--ll-accent); }
.ll-note {
  display: flex; align-items: flex-start; gap: 10px; padding: 12px 14px;
  border-radius: 12px; border: none;
  background: var(--ll-panel); color: var(--ll-text-2); font-size: 14px;
}
.ll-note > .ll-icon { margin-top: 1px; }
.ll-note--ok { background: rgba(126,224,161,.1); color: var(--ll-text); }
.ll-note--ok > .ll-icon { color: var(--ll-ok); }
.ll-note--warn { background: rgba(255,198,74,.1); color: var(--ll-text); }
.ll-note--warn > .ll-icon { color: var(--ll-warn); }
.ll-note--sealed { background: rgba(230,243,156,.1); color: var(--ll-text); }
.ll-note--sealed > .ll-icon { color: var(--ll-sealed); }

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { transition: none !important; animation: none !important; }
}
`;
