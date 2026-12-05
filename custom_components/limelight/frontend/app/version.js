// The editor's own version. It must equal VERSION in const.py and "version" in
// manifest.json; tests/test_version.py checks that.

export const VERSION = '0.4.0';

// The last version that changed engine code (the Python files, services.yaml,
// strings, or manifest.json apart from its version). Only those changes need a
// Home Assistant restart. tests/test_version.py fails when engine files change
// and this was not moved up to the new VERSION.
export const ENGINE_VERSION = '0.4.0';

/**
 * Compare two dotted version strings such as '0.2.1'.
 * @param {string} a
 * @param {string} b
 * @returns {-1|0|1}
 */
export function compareVersions(a, b) {
  const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

/**
 * @typedef {{version: string, engine: string}} Build
 */

/**
 * What the version badge in the top bar says.
 * @param {Build} page  the editor files this page loaded
 * @param {string|null} serverVersion  version Home Assistant started with, or null (demo)
 * @param {Build|null} installed  the editor files installed now (fetched fresh), or null if unknown
 * @returns {{text: string, extra: string, title: string, warn: boolean}}
 */
export function versionNote(page, serverVersion, installed = null) {
  const text = `v${page.version}`;
  const latest = installed && compareVersions(installed.version, page.version) > 0 ? installed : page;
  const pageStale = latest !== page || (!!serverVersion && compareVersions(page.version, serverVersion) < 0);
  const needsRestart = !!serverVersion && compareVersions(latest.engine, serverVersion) > 0;

  if (needsRestart) {
    return {
      text,
      extra: 'restart Home Assistant',
      title: `Limelight ${latest.engine} changed the engine, but Home Assistant is still running ${serverVersion}. `
        + 'Restart Home Assistant, then reload this page.',
      warn: true,
    };
  }
  if (pageStale) {
    const newer = latest !== page ? latest.version : serverVersion;
    return {
      text,
      extra: 'refresh page',
      title: `Limelight ${newer} is installed, but this page is still ${page.version}. `
        + 'Reload the page without the cache (in Safari: Option-Command-R).',
      warn: true,
    };
  }
  if (serverVersion && compareVersions(page.version, serverVersion) !== 0) {
    return {
      text,
      extra: '',
      title: `Limelight ${page.version}. Home Assistant started on ${serverVersion}; `
        + 'the updates since then only changed the editor, so no restart is needed.',
      warn: false,
    };
  }
  return { text, extra: '', title: `Limelight ${page.version}`, warn: false };
}
