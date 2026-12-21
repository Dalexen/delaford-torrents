'use strict';
// ============================================================================
// store.js — Torrents' data file, /data/torrents.json:
//   owners:   { "<hash>": "username" }   // who added each download
//   settings: { downLimit, upLimit,      // KB/s, 0 = no limit
//               ratio,                   // stop sharing at this ratio, 0 = never stop
//               everyoneSees }           // true: people see everyone's downloads
//   log:      [{ at, text }]             // the newest 300 events
// Written safely: to a temporary file first, then renamed over the old one.
// ============================================================================
const fs = require('fs');
const path = require('path');
const config = require('./config');

const FILE = path.join(config.DATA_DIR, 'torrents.json');
let state = null;

function load() {
  if (state) return state;
  try { state = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { state = {}; }
  state.owners = state.owners && typeof state.owners === 'object' ? state.owners : {};
  state.settings = { downLimit: 0, upLimit: 0, ratio: 2, everyoneSees: true, ...(state.settings || {}) };
  state.log = Array.isArray(state.log) ? state.log : [];
  return state;
}
function save() {
  fs.mkdirSync(config.DATA_DIR, { recursive: true });
  fs.writeFileSync(FILE + '.tmp', JSON.stringify(state, null, 1), { mode: 0o600 });
  fs.renameSync(FILE + '.tmp', FILE);
}
function update(fn) { load(); const r = fn(state); save(); return r; }
function event(text) {
  update((s) => { s.log.unshift({ at: new Date().toISOString(), text }); s.log.length = Math.min(s.log.length, 300); });
  console.log(text);
}

module.exports = { load, save, update, event };
