// The editor's own version. It must equal VERSION in const.py and "version" in
// manifest.json; tests/test_version.py checks that.

export const VERSION = '0.2.1';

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
 * What the version badge in the top bar says.
 * @param {string} editorVersion  version of the editor files this page loaded
 * @param {string|null} serverVersion  version Home Assistant is running, or null (demo)
 * @returns {{text: string, extra: string, title: string, warn: boolean}}
 */
export function versionNote(editorVersion, serverVersion) {
  const text = `v${editorVersion}`;
  if (!serverVersion || compareVersions(editorVersion, serverVersion) === 0) {
    return { text, extra: '', title: `Limelight ${editorVersion}`, warn: false };
  }
  if (compareVersions(editorVersion, serverVersion) < 0) {
    return {
      text,
      extra: 'refresh page',
      title: `Home Assistant is running Limelight ${serverVersion}, but this page is still ${editorVersion}. `
        + 'Reload the page without the cache (in Safari: Option-Command-R).',
      warn: true,
    };
  }
  return {
    text,
    extra: 'restart Home Assistant',
    title: `This page is Limelight ${editorVersion}, but Home Assistant is still running ${serverVersion}. `
      + 'Restart Home Assistant, then reload this page.',
    warn: true,
  };
}
