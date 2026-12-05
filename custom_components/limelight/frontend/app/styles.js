// Base styles for the whole app. Injected once into the shadow root.
// Tokens come from SPEC.md section 6.6.

export const baseStyles = `
:host {
  --ll-bg: #0D0E13;
  --ll-panel: #15171F;
  --ll-raised: #1C1F2A;
  --ll-line: #232634;
  --ll-line-strong: #3A3D4E;
  --ll-text: #EEECF3;
  --ll-text-2: #B4B2C2;
  --ll-text-3: #9290A3;
  --ll-accent: #FFB44A;
  --ll-on-accent: #1A1206;
  --ll-ok: #5FD4A8;
  --ll-warn: #FFC64A;
  --ll-bad: #FF8B73;
  --ll-sealed: #B79BFF;
  --ll-font: 'DM Sans', system-ui, sans-serif;
  --ll-display: 'Bricolage Grotesque', 'DM Sans', system-ui, sans-serif;
  --ll-mono: 'DM Mono', ui-monospace, monospace;
  --ll-radius: 14px;
  --ll-radius-ctl: 10px;
  --ll-radius-clip: 7px;
  display: block;
  height: 100%;
  background: var(--ll-bg);
  color: var(--ll-text);
  font-family: var(--ll-font);
  font-size: 15px;
  line-height: 1.45;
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
  min-height: 40px; padding: 0 16px;
  border: 1px solid var(--ll-line-strong); border-radius: var(--ll-radius-ctl);
  background: var(--ll-raised); color: var(--ll-text);
  font-weight: 500; line-height: 1.2; text-decoration: none; white-space: nowrap;
  cursor: pointer; user-select: none; -webkit-tap-highlight-color: transparent;
  transition: background .12s, border-color .12s, color .12s, transform .06s;
}
.ll-btn:hover { background: #262a38; border-color: #50546a; }
.ll-btn:active { transform: translateY(1px); }
.ll-btn[disabled], .ll-btn[aria-disabled="true"] { opacity: .45; cursor: not-allowed; pointer-events: none; }
.ll-btn--primary { background: var(--ll-accent); border-color: var(--ll-accent); color: var(--ll-on-accent); font-weight: 700; }
.ll-btn--primary:hover { background: #FFC570; border-color: #FFC570; }
.ll-btn--ghost { background: transparent; border-color: transparent; color: var(--ll-text-2); }
.ll-btn--ghost:hover { background: var(--ll-raised); border-color: var(--ll-line); color: var(--ll-text); }
.ll-btn--danger { color: var(--ll-bad); border-color: rgba(255,139,115,.4); background: transparent; }
.ll-btn--danger:hover { background: rgba(255,139,115,.12); border-color: var(--ll-bad); }
.ll-btn--icon { width: 40px; padding: 0; }

/* ----- form controls ----- */
.ll-input, .ll-select, .ll-textarea {
  width: 100%; min-height: 40px; padding: 0 12px;
  background: var(--ll-bg); color: var(--ll-text);
  border: 1px solid var(--ll-line-strong); border-radius: var(--ll-radius-ctl);
  transition: border-color .12s, background .12s;
}
.ll-textarea { padding: 10px 12px; min-height: 84px; resize: vertical; }
.ll-input::placeholder, .ll-textarea::placeholder { color: var(--ll-text-3); }
.ll-input:hover, .ll-select:hover, .ll-textarea:hover { border-color: #50546a; }
.ll-input:focus-visible, .ll-select:focus-visible, .ll-textarea:focus-visible { outline: none; border-color: var(--ll-accent); box-shadow: 0 0 0 3px rgba(255,180,74,.25); }
.ll-input[disabled], .ll-select[disabled], .ll-textarea[disabled] { opacity: .5; cursor: not-allowed; }
.ll-input[aria-invalid="true"] { border-color: var(--ll-bad); }
.ll-select {
  appearance: none; -webkit-appearance: none; padding-right: 34px; cursor: pointer;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23B4B2C2' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E");
  background-repeat: no-repeat; background-position: right 10px center; background-size: 16px;
  color-scheme: dark;
}
.ll-select option { background: var(--ll-raised); color: var(--ll-text); }
input[type="number"].ll-input { font-family: var(--ll-mono); }
.ll-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.ll-label { font-size: 13px; font-weight: 500; color: var(--ll-text-2); }
.ll-hint { font-size: 12.5px; color: var(--ll-text-3); }
.ll-slider { width: 100%; min-height: 40px; accent-color: var(--ll-accent); background: transparent; cursor: pointer; margin: 0; }
.ll-colorinput {
  width: 40px; height: 40px; padding: 3px; cursor: pointer;
  background: var(--ll-bg); border: 1px solid var(--ll-line-strong); border-radius: var(--ll-radius-ctl);
}
.ll-colorinput::-webkit-color-swatch-wrapper { padding: 0; }
.ll-colorinput::-webkit-color-swatch { border: none; border-radius: 6px; }
.ll-colorinput::-moz-color-swatch { border: none; border-radius: 6px; }
.ll-colorpicker { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }

/* ----- swatch ----- */
.ll-swatch {
  --sw: 28px;
  position: relative; display: inline-flex; align-items: center; justify-content: center; flex: none;
  width: var(--sw); height: var(--sw); padding: 0; border-radius: 50%;
  border: 2px solid var(--ll-line-strong); background: #888; color: #fff; cursor: default;
  box-shadow: inset 0 0 0 2px var(--ll-bg);
}
button.ll-swatch { cursor: pointer; transition: transform .1s, border-color .12s; }
button.ll-swatch:hover { transform: scale(1.1); border-color: var(--ll-text-2); }
.ll-swatch.is-selected { border-color: var(--ll-accent); box-shadow: inset 0 0 0 2px var(--ll-bg), 0 0 0 2px rgba(255,180,74,.25); }
.ll-swatch--reveal { background: repeating-linear-gradient(45deg, #B79BFF 0 5px, #6E54C8 5px 10px); color: #130B2E; }

/* ----- layout ----- */
.ll-row { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
.ll-col { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.ll-grid { display: grid; gap: 14px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr)); }
.ll-page { width: 100%; max-width: 1100px; margin: 0 auto; padding: 24px 20px 56px; }
@media (max-width: 600px) { .ll-page { padding: 16px 14px 40px; } }
.ll-card {
  background: var(--ll-panel); border: 1px solid var(--ll-line); border-radius: var(--ll-radius);
  padding: 18px; min-width: 0;
}
.ll-h1 { font-family: var(--ll-display); font-weight: 700; font-size: 28px; line-height: 1.15; letter-spacing: -.01em; }
.ll-h2 { font-family: var(--ll-display); font-weight: 700; font-size: 20px; line-height: 1.2; }
.ll-mono { font-family: var(--ll-mono); font-feature-settings: 'tnum'; }
.ll-muted { color: var(--ll-text-2); }
.ll-empty {
  display: flex; flex-direction: column; align-items: center; gap: 12px; text-align: center;
  padding: 40px 20px; border: 1px dashed var(--ll-line-strong); border-radius: var(--ll-radius);
  color: var(--ll-text-2);
}

/* ----- segmented control ----- */
.ll-seg {
  display: inline-flex; padding: 3px; gap: 2px; max-width: 100%;
  background: var(--ll-bg); border: 1px solid var(--ll-line-strong); border-radius: var(--ll-radius-ctl);
}
.ll-seg-btn {
  min-height: 32px; padding: 0 14px; border: 0; border-radius: 7px; background: transparent;
  color: var(--ll-text-2); font-weight: 500; cursor: pointer; white-space: nowrap;
  transition: background .12s, color .12s;
}
.ll-seg-btn:hover { color: var(--ll-text); background: var(--ll-raised); }
.ll-seg-btn.is-on { background: var(--ll-accent); color: var(--ll-on-accent); font-weight: 700; }
.ll-seg-btn[disabled] { opacity: .45; cursor: not-allowed; }

/* ----- chips and notes ----- */
.ll-chip {
  display: inline-flex; align-items: center; gap: 6px; padding: 2px 10px; min-height: 24px;
  border-radius: 999px; font-size: 12.5px; font-weight: 500; white-space: nowrap;
  background: var(--ll-raised); border: 1px solid var(--ll-line-strong); color: var(--ll-text-2);
}
.ll-chip--fast { color: var(--ll-ok); border-color: rgba(95,212,168,.4); }
.ll-chip--steady { color: var(--ll-text); }
.ll-chip--slow { color: var(--ll-warn); border-color: rgba(255,198,74,.4); }
.ll-chip--warn { color: var(--ll-warn); border-color: rgba(255,198,74,.4); background: rgba(255,198,74,.08); }
.ll-chip--sealed { color: var(--ll-sealed); border-color: rgba(183,155,255,.45); background: rgba(183,155,255,.1); }
.ll-note {
  display: flex; align-items: flex-start; gap: 10px; padding: 12px 14px;
  border-radius: var(--ll-radius-ctl); border: 1px solid var(--ll-line-strong);
  background: var(--ll-raised); color: var(--ll-text-2); font-size: 14px;
}
.ll-note > .ll-icon { margin-top: 2px; }
.ll-note--ok { border-color: rgba(95,212,168,.4); background: rgba(95,212,168,.08); color: var(--ll-text); }
.ll-note--ok > .ll-icon { color: var(--ll-ok); }
.ll-note--warn { border-color: rgba(255,198,74,.4); background: rgba(255,198,74,.08); color: var(--ll-text); }
.ll-note--warn > .ll-icon { color: var(--ll-warn); }
.ll-note--sealed { border-color: rgba(183,155,255,.45); background: rgba(183,155,255,.09); color: var(--ll-text); }
.ll-note--sealed > .ll-icon { color: var(--ll-sealed); }

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { transition: none !important; animation: none !important; }
}
`;
