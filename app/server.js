'use strict';
// ============================================================================
// server.js — Torrents (codename Delaford): a torrent client on your home
// server, used from any browser at home.
//
//  • The download engine is Transmission's daemon (lib/transmission.js),
//    started and watched by this app; its control port stays inside the
//    container. Finished downloads land in the server's Downloads folder.
//  • The pages (port 8098): add a magnet link or a .torrent file, follow
//    progress, pause, remove, and download finished files to this device.
//  • Signing in: home accounts (Accounts or WebMail) or Torrents' own admin
//    password (lib/signin.js). People manage their own downloads;
//    administrators manage all of them and the settings.
// No frameworks: just Node's built-in http module.
// ============================================================================
const http = require('http');
const fs = require('fs');
const path = require('path');
const config = require('./lib/config');
const U = require('./lib/util');
const store = require('./lib/store');
const tr = require('./lib/transmission');
const V = require('./lib/views');
const signin = require('./lib/signin');

const PUBLIC = path.join(__dirname, 'public');
const STATIC = {
  '/classic.css': ['classic.css', 'text/css; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/icons.js': ['icons.js', 'text/javascript; charset=utf-8'],
  '/dialog.js': ['dialog.js', 'text/javascript; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/icon.svg': ['icon.svg', 'image/svg+xml'],
};

const auth = signin.create({
  updates: { repo: 'Dalexen/delaford-torrents' },
  appName: config.APP_NAME,
  appId: 'torrents',
  cookie: 'dt_session',
  dataDir: config.DATA_DIR,
  webmailUrl: config.WEBMAIL_URL,
  accountsUrl: config.ACCOUNTS_URL,
  page: V.signinPage,
  welcome: {
    about: 'A torrent client on your home server: add a magnet link or a .torrent file from any browser, and the download finishes on the server even when your computer is off.',
    next: [{ href: '/', label: 'Downloads', text: 'add your first download' }],
  },
});

const flashes = new WeakMap();
const takeFlash = (s) => { const f = flashes.get(s) || {}; flashes.delete(s); return f; };
const setFlash = (s, msg, kind = 'ok') => flashes.set(s, { msg, kind });
const who = (s) => s.displayName || s.username;

// The downloads this person sees.
async function visible(s) {
  const st = store.load();
  const all = (await tr.list()).sort((a, b) => b.addedDate - a.addedDate);
  return s.admin || st.settings.everyoneSees ? all : all.filter((t) => st.owners[t.hashString] === s.username);
}
const mayChange = (s, hash) => s.admin || store.load().owners[hash] === s.username;

// Send one finished file of a download, if it's inside the Downloads folder.
function sendFile(req, res, file) {
  const real = fs.realpathSync(file);
  const root = fs.realpathSync(config.DOWNLOAD_DIR);
  if (!real.startsWith(root + path.sep)) return U.send(res, 403, 'Not allowed.\n', { 'Content-Type': 'text/plain' });
  const size = fs.statSync(real).size;
  const name = path.basename(real);
  const headers = {
    'Content-Type': 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store',
    'Content-Disposition': `attachment; filename="${name.replace(/[^\x20-\x7e]|"/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`,
  };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (m && (m[1] || m[2])) {
    const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
    const end = m[1] && m[2] ? Math.min(size - 1, Number(m[2])) : size - 1;
    if (start > end || start >= size) return U.send(res, 416, '', { 'Content-Range': `bytes */${size}` });
    res.writeHead(206, { ...U.SECURITY_HEADERS, ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
    return fs.createReadStream(real, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...U.SECURITY_HEADERS, ...headers, 'Content-Length': size });
  return fs.createReadStream(real).pipe(res);
}

async function pages(req, res, url, s, csrf) {
  const p = url.pathname;
  const admin = s.admin;
  let form = {};
  if (req.method === 'POST') {
    form = await U.readForm(req, p === '/add' ? 8 * 1024 * 1024 : 64 * 1024);
    if (!U.csrfOk(req, form.csrf)) return U.html(res, V.errorPage({ csrf, admin, title: 'Try again', message: 'That form was out of date. Go back, reload the page and try again.' }), 403);
  }

  if (p === '/' && req.method === 'GET') {
    const f = takeFlash(s);
    let list = [];
    let stats = null;
    if (tr.state.running) {
      try { [list, stats] = await Promise.all([visible(s), tr.stats()]); } catch (e) { f.msg = f.msg || `Transmission didn't answer: ${e.message}`; f.kind = 'error'; }
    }
    return U.html(res, V.listPage({ csrf, admin, me: s.username, list, owners: store.load().owners, stats, engine: tr.state, flashMsg: f.msg, flashKind: f.kind }));
  }
  // Just the list, for app.js to refresh it.
  if (p === '/list' && req.method === 'GET') {
    const list = tr.state.running ? await visible(s).catch(() => []) : [];
    return U.send(res, 200, V.listHtml({ csrf, list, owners: store.load().owners, me: s.username, admin }), { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  }

  if (p === '/add' && req.method === 'POST') {
    const magnet = String(form.magnet || '').trim();
    const metainfo = String(form.metainfo || '').replace(/\s+/g, '');
    try {
      if (!tr.state.running) throw new Error('The download engine isn\u2019t running yet. Try again in a minute.');
      let r;
      if (metainfo) {
        if (!/^[A-Za-z0-9+/]+=*$/.test(metainfo) || metainfo.length > 7 * 1024 * 1024) throw new Error('That doesn\u2019t look like a .torrent file.');
        r = await tr.add({ metainfo });
      } else if (/^magnet:\?/i.test(magnet) && /xt=urn:bt[im]h:/i.test(magnet) && magnet.length < 8192) {
        r = await tr.add({ magnet });
      } else throw new Error('Paste a magnet link (it starts with "magnet:?") or choose a .torrent file.');
      if (r.duplicate) setFlash(s, `${r.name} is already in the list.`, 'info');
      else {
        store.update((st) => { st.owners[r.hash] = s.username; });
        store.event(`${who(s)} added ${r.name}`);
        setFlash(s, `Added ${r.name}.`);
      }
    } catch (e) { setFlash(s, e.message.replace(/^invalid or corrupt torrent file$/, 'That .torrent file is damaged or isn\u2019t a torrent.'), 'error'); }
    return U.redirect(res, '/');
  }

  const m = /^\/t\/([0-9a-f]{40})(?:\/(pause|resume|remove|file\/(\d+)))?$/.exec(p);
  if (m) {
    const hash = m[1];
    const t = tr.state.running ? await tr.get(hash).catch(() => null) : null;
    const owner = store.load().owners[hash] || '';
    const seen = t && (admin || store.load().settings.everyoneSees || owner === s.username);
    if (!seen) return U.html(res, V.errorPage({ csrf, admin, title: 'Not found', message: 'That download isn\u2019t in the list (any more).' }), 404);
    if (!m[2] && req.method === 'GET') {
      const f = takeFlash(s);
      return U.html(res, V.torrentPage({ csrf, admin, mine: mayChange(s, hash), t, owner, flashMsg: f.msg, flashKind: f.kind }));
    }
    if (m[3] !== undefined && req.method === 'GET') {
      const file = (t.files || [])[Number(m[3])];
      if (!file || file.bytesCompleted < file.length) return U.html(res, V.errorPage({ csrf, admin, title: 'Not ready', message: 'That file hasn\u2019t finished downloading.' }), 404);
      try { return sendFile(req, res, path.join(t.downloadDir, file.name)); } catch { return U.html(res, V.errorPage({ csrf, admin, title: 'Not found', message: 'That file isn\u2019t in the Downloads folder any more.' }), 404); }
    }
    if (req.method !== 'POST' || !mayChange(s, hash)) return U.redirect(res, `/t/${hash}`);
    if (m[2] === 'pause') { await tr.pause([hash]); return U.redirect(res, req.headers.referer && /\/t\//.test(req.headers.referer) ? `/t/${hash}` : '/'); }
    if (m[2] === 'resume') { await tr.resume([hash]); return U.redirect(res, req.headers.referer && /\/t\//.test(req.headers.referer) ? `/t/${hash}` : '/'); }
    if (m[2] === 'remove') {
      const files = form.files === '1';
      await tr.remove([hash], files);
      store.update((st) => { delete st.owners[hash]; });
      store.event(`${who(s)} removed ${t.name}${files ? ' and deleted its files' : ''}`);
      setFlash(s, files ? `${t.name} was removed and its files deleted.` : `${t.name} was removed from the list. Its files are still in the Downloads folder.`);
      return U.redirect(res, '/');
    }
  }

  if (!admin) return U.html(res, V.errorPage({ csrf, admin, title: 'Not found', message: 'There is no page here.' }), 404);

  if (p === '/settings' && req.method === 'GET') {
    const f = takeFlash(s);
    return U.html(res, V.settingsPage({ csrf, settings: store.load().settings, engine: tr.state, port: tr.state.running ? await tr.portOpen() : null, flashMsg: f.msg, flashKind: f.kind }));
  }
  if (p === '/settings' && req.method === 'POST') {
    const n = (v, max) => { const x = Number(v); return Number.isFinite(x) && x >= 0 && x <= max ? x : 0; };
    const next = { downLimit: Math.round(n(form.downLimit, 1e6)), upLimit: Math.round(n(form.upLimit, 1e6)), ratio: Math.round(n(form.ratio, 100) * 10) / 10, everyoneSees: form.everyoneSees === '1' };
    store.update((st) => { st.settings = { ...st.settings, ...next }; });
    try { await tr.applySettings(next); setFlash(s, 'Saved.'); } catch (e) { setFlash(s, `Saved, but Transmission didn't take it yet: ${e.message}`, 'error'); }
    store.event(`${who(s)} changed the settings`);
    return U.redirect(res, '/settings');
  }
  if (p === '/activity' && req.method === 'GET') return U.html(res, V.activityPage({ csrf, log: store.load().log.slice(0, 200) }));

  return U.html(res, V.errorPage({ csrf, admin, title: 'Not found', message: 'There is no page here.' }), 404);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;
    if (!config.ALLOW_PUBLIC && !U.isPrivate(U.clientIp(req))) return U.send(res, 403, 'Torrents only answers on your own network.', { 'Content-Type': 'text/plain' });
    if (p === '/health') return U.json(res, { ok: true, engine: tr.state.running });
    if (STATIC[p]) {
      const [file, type] = STATIC[p];
      return U.send(res, 200, fs.readFileSync(path.join(PUBLIC, file)), { 'Content-Type': type, 'Cache-Control': 'public, max-age=300' });
    }
    if (await auth.handle(req, res, url)) return;
    const s = auth.guard(req, res, url);
    if (!s) return;
    const csrf = U.csrfToken(req, res);
    res.signinHeader = auth.headerHtml(s, auth.csrf(req, res));
    return await pages(req, res, url, s, csrf);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) U.json(res, { error: e.status === 413 ? 'Too much data.' : 'Something went wrong.' }, e.status || 500);
  }
});

store.load();
tr.start();
// Once Transmission answers, give it the saved speed limits and ratio.
const applyWhenUp = setInterval(() => {
  if (!tr.state.running) return;
  clearInterval(applyWhenUp);
  tr.applySettings(store.load().settings).catch((e) => console.error('settings:', e.message));
}, 1000);
server.listen(config.WEB_PORT, () => console.log(`Torrents on port ${config.WEB_PORT}`));
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => { tr.stop(); server.close(); setTimeout(() => process.exit(0), 1500); });
}
