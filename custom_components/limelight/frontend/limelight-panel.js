// The Home Assistant panel entry: <limelight-panel>.

import { mountApp } from './app/main.js';
import { createHaApi } from './app/hass-api.js';

// Home Assistant loads this file as limelight-panel.js?v=<the version it is running>.
const SERVER_VERSION = (() => {
  try { return new URL(import.meta.url).searchParams.get('v'); } catch { return null; }
})();

if (!customElements.get('limelight-panel')) {
  class LimelightPanel extends HTMLElement {
    constructor() {
      super();
      this._shadow = this.attachShadow({ mode: 'open' });
      this._shadow.appendChild(Object.assign(document.createElement('style'), {
        textContent: ':host{display:block;height:100%}',
      }));
      this._api = createHaApi();
      this._app = null;
      this._hass = null;
      this._narrow = false;
      this._route = null;
      this._panel = null;
    }

    set hass(value) {
      this._hass = value;
      this._api.setHass(value);
      this._mount();
    }
    get hass() { return this._hass; }

    set narrow(value) { this._narrow = value; }
    get narrow() { return this._narrow; }
    set route(value) { this._route = value; }
    get route() { return this._route; }
    set panel(value) { this._panel = value; }
    get panel() { return this._panel; }

    connectedCallback() {
      // Home Assistant puts the panel in wrappers with no set height, so "100%" would
      // collapse. Fill the window instead (inline style beats the app's own :host rule).
      this.style.cssText = 'display:block;height:100vh;height:100dvh';
      this._mount();
    }

    disconnectedCallback() {
      if (this._app) {
        this._app.destroy();
        this._app = null;
      }
    }

    _mount() {
      if (this._app || !this._hass || !this.isConnected) return;
      this._app = mountApp(this._shadow, { api: this._api, serverVersion: SERVER_VERSION });
    }
  }
  customElements.define('limelight-panel', LimelightPanel);
}
