'use strict';
// ============================================================================
// transmission.js — the download engine: Transmission's daemon, started and
// watched here (restarted if it stops), and spoken to over its control
// interface (RPC), which only listens inside the container (127.0.0.1).
// Docs: https://github.com/transmission/transmission/blob/main/docs/rpc-spec.md
// ============================================================================
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const config = require('./config');

const CONF = path.join(config.DATA_DIR, 'transmission');
const RPC = `http://127.0.0.1:${config.RPC_PORT}/transmission/rpc`;
const state = { running: false, error: '', version: '', startedAt: 0 };
let child = null;
let sessionId = '';
let stopping = false;
let restarts = 0;

// Start the daemon (in the foreground, as our child).
function start() {
  fs.mkdirSync(CONF, { recursive: true });
  fs.mkdirSync(path.join(config.DOWNLOAD_DIR, '.incomplete'), { recursive: true });
  // umask 0: finished downloads can be moved and deleted from the Downloads share.
  const settingsFile = path.join(CONF, 'settings.json');
  let s = {};
  try { s = JSON.parse(fs.readFileSync(settingsFile, 'utf8')); } catch { /* first start */ }
  // No UPnP/NAT-PMP (most home gateways, T-Mobile's included, don't answer it, and asking
  // again every few seconds fills the log): forward the peer port on the router instead.
  // message-level 2: only errors in the log.
  fs.writeFileSync(settingsFile, JSON.stringify({ ...s, umask: 0, 'rpc-host-whitelist-enabled': false, 'rename-partial-files': true, 'port-forwarding-enabled': false, 'message-level': 2 }, null, 2));
  const args = ['-f', '-g', CONF, '-r', '127.0.0.1', '-p', String(config.RPC_PORT), '-T', '-a', '127.0.0.1',
    '-w', config.DOWNLOAD_DIR, '--incomplete-dir', path.join(config.DOWNLOAD_DIR, '.incomplete'), '-P', String(config.PEER_PORT), '-M'];
  try {
    child = spawn('transmission-daemon', args, { stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) { state.error = `Transmission couldn't start: ${e.message}`; return; }
  state.startedAt = Date.now();
  child.on('error', (e) => { state.running = false; state.error = e.code === 'ENOENT' ? 'Transmission isn\u2019t installed in the container (it installs when the app starts: is the internet working?).' : e.message; });
  // Errors and warnings only (Transmission marks each line with its level).
  const log = (d) => String(d).split('\n').forEach((l) => { const t = l.trim(); if (t && !/\]\s+(inf|dbg|trc)\s/.test(t)) console.log('transmission:', t.slice(0, 300)); });
  child.stdout.on('data', log);
  child.stderr.on('data', log);
  child.on('exit', (code) => {
    state.running = false;
    child = null;
    if (stopping) return;
    state.error = state.error || `Transmission stopped (code ${code}). Starting it again\u2026`;
    restarts += 1;
    setTimeout(start, Math.min(60e3, 2000 * restarts));
  });
  // Wait for it to answer.
  (async () => {
    for (let i = 0; i < 40 && child; i++) {
      await new Promise((r) => setTimeout(r, 500));
      try {
        const r = await rpc('session-get', { fields: ['version'] });
        state.running = true; state.error = ''; state.version = r.version; restarts = 0;
        return;
      } catch { /* not yet */ }
    }
  })();
}
function stop() { stopping = true; if (child) child.kill('SIGTERM'); }

// One RPC call. Transmission answers 409 with a session id first; then we repeat.
async function rpc(method, args = {}) {
  for (let i = 0; i < 2; i++) {
    const r = await fetch(RPC, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Transmission-Session-Id': sessionId }, body: JSON.stringify({ method, arguments: args }), signal: AbortSignal.timeout(15000) });
    if (r.status === 409) { sessionId = r.headers.get('x-transmission-session-id') || ''; continue; }
    const j = await r.json();
    if (j.result !== 'success') throw new Error(j.result || 'Transmission said no.');
    return j.arguments || {};
  }
  throw new Error('Transmission didn\u2019t accept the request.');
}

// Transmission's status numbers, in words.
const STATUS = { 0: 'Paused', 1: 'Waiting to check', 2: 'Checking', 3: 'Waiting', 4: 'Downloading', 5: 'Waiting to share', 6: 'Sharing' };
const FIELDS = ['id', 'hashString', 'name', 'status', 'percentDone', 'rateDownload', 'rateUpload', 'eta', 'totalSize', 'sizeWhenDone', 'leftUntilDone',
  'uploadedEver', 'downloadedEver', 'uploadRatio', 'addedDate', 'doneDate', 'error', 'errorString', 'peersConnected', 'peersSendingToUs', 'downloadDir', 'isFinished', 'metadataPercentComplete', 'magnetLink'];

async function list() { return (await rpc('torrent-get', { fields: FIELDS })).torrents || []; }
async function get(hash) { return ((await rpc('torrent-get', { ids: [hash], fields: [...FIELDS, 'files', 'fileStats', 'comment', 'creator', 'trackerStats'] })).torrents || [])[0] || null; }

// Add a magnet link or a .torrent file (its bytes, as base64). Returns { hash, name, duplicate }.
async function add({ magnet, metainfo }) {
  const a = await rpc('torrent-add', magnet ? { filename: magnet } : { metainfo });
  const t = a['torrent-added'] || a['torrent-duplicate'];
  if (!t) throw new Error('Transmission didn\u2019t add it.');
  return { hash: t.hashString, name: t.name, duplicate: Boolean(a['torrent-duplicate']) };
}
const startT = (hashes) => rpc('torrent-start', { ids: hashes });
const stopT = (hashes) => rpc('torrent-stop', { ids: hashes });
const remove = (hashes, deleteData) => rpc('torrent-remove', { ids: hashes, 'delete-local-data': Boolean(deleteData) });

// Speed limits (KB/s, 0 = none) and the ratio at which to stop sharing (0 = never).
async function applySettings({ downLimit, upLimit, ratio }) {
  await rpc('session-set', {
    'speed-limit-down': Math.max(1, downLimit), 'speed-limit-down-enabled': downLimit > 0,
    'speed-limit-up': Math.max(1, upLimit), 'speed-limit-up-enabled': upLimit > 0,
    seedRatioLimit: ratio > 0 ? ratio : 2, seedRatioLimited: ratio > 0,
  });
}
async function stats() {
  const [s, sess] = await Promise.all([rpc('session-stats'), rpc('session-get', { fields: ['download-dir-free-space', 'peer-port', 'version'] })]);
  return { down: s.downloadSpeed, up: s.uploadSpeed, active: s.activeTorrentCount, free: sess['download-dir-free-space'], port: sess['peer-port'] };
}
async function portOpen() { try { return (await rpc('port-test'))['port-is-open'] === true; } catch { return null; } }

module.exports = { start, stop, rpc, list, get, add, resume: startT, pause: stopT, remove, applySettings, stats, portOpen, state, STATUS, CONF };
