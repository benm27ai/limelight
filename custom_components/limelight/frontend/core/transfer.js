// Show files: download a show to keep a copy, and import one back. Pure module.
// The file holds the show document only. It never holds the sealed answer (that is not part
// of a show) or the song audio (too big; the file keeps its Spotify link and the name of the
// song file stored on Home Assistant).

import { migrate } from './model.js';

export const FILE_FORMAT = 'limelight-show';
export const FILE_FORMAT_VERSION = 1;

/**
 * The contents of a show file.
 * @param {object} show
 * @param {{appVersion:string, exportedAt:string}} meta
 */
export function showFile(show, { appVersion, exportedAt }) {
  return {
    format: FILE_FORMAT,
    formatVersion: FILE_FORMAT_VERSION,
    app: 'Limelight',
    appVersion,
    exportedAt,
    show,
  };
}

/** A safe file name, e.g. "Baby reveal 2026-12-05.limelight.json". */
export function showFileName(show, dateIso = '') {
  const base = String(show?.name || 'Show').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Show';
  const day = String(dateIso).slice(0, 10);
  return `${base}${day ? ` ${day}` : ''}.limelight.json`;
}

/**
 * Read a show file. Returns a show ready to save as a new show (new id, rev 0).
 * Throws an Error with a plain message the user can read.
 * @param {string} text
 * @param {{newId:string}} opts
 */
export function readShowFile(text, { newId }) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('This file is not a Limelight show.'); }
  let doc = null;
  if (data && data.format === FILE_FORMAT && data.show && typeof data.show === 'object') {
    if (Number(data.formatVersion) > FILE_FORMAT_VERSION) {
      throw new Error('This show was saved by a newer Limelight. Update Limelight, then import it again.');
    }
    doc = data.show;
  } else if (data && typeof data === 'object' && Array.isArray(data.segments) && Array.isArray(data.tracks)) {
    doc = data; // a bare show document
  }
  if (!doc) throw new Error('This file is not a Limelight show.');
  const show = migrate(doc);
  show.id = newId;
  show.rev = 0;
  show.name = `${String(doc.name || 'Show').trim() || 'Show'} (imported)`;
  return show;
}
