'use strict';
// ============================================================================
// views.js — the HTML for every page, built as template strings. Anything
// that came from a person or a torrent goes through esc() so it can't inject
// HTML. Styling: public/classic.css (the shared "Classic Live" theme) and
// public/style.css.
// ============================================================================
const { esc, fmtSize, fmtTime, ago } = require('./util');
const icons = require('./icons');
const config = require('./config');
const { STATUS } = require('./transmission');

const BRAND = config.APP_NAME;            // "Torrents" (Delaford is only the codename)
const brandHtml = () => `${icons.logo('torrents')}<span>${esc(BRAND)}</span>`;

function page(title, body) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} - ${esc(BRAND)}</title>
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/classic.css">
<link rel="stylesheet" href="/style.css">
</head>
<body>
${body}
<script src="/dialog.js"></script>
<script src="/app.js"></script>
</body>
</html>`;
}
function flash(msg, kind = 'info') {
  if (!msg) return '';
  return `<div class="cl-note ${kind === 'info' ? '' : esc(kind)}" role="status">${esc(msg)}</div>`;
}
const hidden = (csrf) => `<input type="hidden" name="csrf" value="${esc(csrf)}">`;
const postButton = (action, csrf, label, { cls = 'cl-btn cl-btn-small', confirm = '' } = {}) => `<form method="post" action="${esc(action)}" class="dt-inline"${confirm ? ` data-confirm="${esc(confirm)}"` : ''}>${hidden(csrf)}<button class="${cls}" type="submit">${esc(label)}</button></form>`;

function shell(title, active, inner, { csrf, admin }) {
  const item = (href, id, label, icon) => `<a class="cl-item${active === id ? ' active' : ''}" href="${href}">${icons.svg(icon)}<span class="cl-name">${label}</span></a>`;
  return page(title, `
<div class="cl-app" data-csrf="${esc(csrf)}">
  <header class="cl-header">
    <a class="cl-brand" href="/">${brandHtml()}</a>
    <div class="cl-header-links"><!--signin--></div>
  </header>
  <div class="cl-body">
    <nav class="cl-nav">
      <div class="cl-nav-head">Downloads</div>
      <div class="cl-navlist">
        ${item('/', 'list', 'Downloads', 'download')}
        ${admin ? item('/settings', 'settings', 'Settings', 'settings') : ''}
        ${admin ? item('/activity', 'activity', 'Activity', 'clock') : ''}
      </div>
    </nav>
    <main class="cl-main">${inner}</main>
  </div>
  <footer class="cl-footer"><span>${esc(BRAND)}</span> &middot; <span>Downloads on your home server</span></footer>
</div>`);
}

const speed = (b) => (b > 0 ? `${fmtSize(b)}/s` : '');
function eta(s) {
  if (!(s > 0)) return '';
  if (s < 90) return `${s} s`;
  if (s < 5400) return `${Math.round(s / 60)} min`;
  if (s < 172800) return `${Math.round(s / 3600)} h`;
  return `${Math.round(s / 86400)} days`;
}
function stateText(t) {
  if (t.error) return { kind: 'bad', text: t.errorString || 'Error' };
  if (t.metadataPercentComplete < 1 && t.status === 4) return { kind: 'run', text: 'Finding the files\u2026' };
  if (t.status === 0 && t.percentDone >= 1) return { kind: 'ok', text: 'Done' };
  if (t.status === 6 || t.status === 5) return { kind: 'ok', text: 'Done, sharing' };
  if (t.status === 4) return { kind: 'run', text: t.peersSendingToUs ? `Downloading from ${t.peersSendingToUs}` : 'Looking for people to download from' };
  return { kind: '', text: STATUS[t.status] || 'Unknown' };
}

// The Downloads list (also fetched by app.js every few seconds to refresh it).
function listHtml({ csrf, list, owners, me, admin }) {
  if (!list.length) return '<div class="cl-box-body cl-muted">Nothing here yet. Add a magnet link or a .torrent file above.</div>';
  const rows = list.map((t) => {
    const st = stateText(t);
    const mine = admin || owners[t.hashString] === me;
    const pct = Math.floor(t.percentDone * 1000) / 10;
    return `<tr>
      <td class="dt-name"><a href="/t/${esc(t.hashString)}"><b>${esc(t.name)}</b></a>
        <div class="dt-bar ${st.kind}" aria-label="${pct}% done"><i style="width:${pct}%"></i></div>
        <div class="cl-small cl-muted"><span class="dt-state ${st.kind}">${esc(st.text)}</span> &middot; ${pct}% of ${esc(fmtSize(t.sizeWhenDone))}${t.status === 4 && t.eta > 0 ? ` &middot; ${esc(eta(t.eta))} left` : ''}${owners[t.hashString] ? ` &middot; added by ${esc(owners[t.hashString])}` : ''}</div></td>
      <td class="num nowrap">${esc(speed(t.rateDownload))}</td>
      <td class="num nowrap">${esc(speed(t.rateUpload))}</td>
      <td class="nowrap">${mine ? (t.status === 0
    ? postButton(`/t/${t.hashString}/resume`, csrf, 'Resume')
    : postButton(`/t/${t.hashString}/pause`, csrf, 'Pause')) : ''}</td>
    </tr>`;
  }).join('');
  return `<table class="cl-table dt-table"><thead><tr><th>Download</th><th class="num">Down</th><th class="num">Up</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
}

function listPage({ csrf, admin, me, list, owners, stats, engine, flashMsg, flashKind }) {
  return shell('Downloads', 'list', `${flash(flashMsg, flashKind)}
${engine.running ? '' : flash(engine.error || 'Starting the download engine\u2026', engine.error ? 'error' : 'info')}
<form method="post" action="/add" class="cl-box dt-add" id="add-form">
  ${hidden(csrf)}<input type="hidden" name="metainfo" id="metainfo"><input type="hidden" name="filename" id="filename">
  <div class="cl-box-title">Add a download</div>
  <div class="cl-box-body">
    <label class="cl-field dt-wide"><span>Magnet link:</span><input class="cl-input" name="magnet" placeholder="magnet:?xt=urn:btih:&hellip;" autocomplete="off" spellcheck="false"></label>
    <div class="dt-or">or <label class="cl-btn">Choose a .torrent file&hellip;<input type="file" id="torrent-file" accept=".torrent,application/x-bittorrent" hidden></label> <span id="torrent-name" class="cl-small cl-muted"></span></div>
    <p><button class="cl-btn cl-btn-primary" type="submit">Add</button>
      <span class="cl-small cl-muted">Finished downloads go to the <b>Downloads</b> folder on the server. Only download what you have the right to.</span></p>
  </div>
</form>
<div class="cl-box">
  <div class="cl-box-title">Downloads ${stats ? `<span class="cl-small cl-muted">&middot; ${stats.down ? `&darr; ${esc(speed(stats.down))} ` : ''}${stats.up ? `&uarr; ${esc(speed(stats.up))} ` : ''}${Number.isFinite(stats.free) ? `&middot; ${esc(fmtSize(stats.free))} free` : ''}</span>` : ''}</div>
  <div id="dl-list" data-refresh="/list">${listHtml({ csrf, list, owners, me, admin })}</div>
</div>`, { csrf, admin });
}

function torrentPage({ csrf, admin, mine, t, owner, flashMsg, flashKind }) {
  const st = stateText(t);
  const files = (t.files || []).map((f, i) => {
    const done = f.length > 0 && f.bytesCompleted >= f.length;
    const pct = f.length ? Math.floor((f.bytesCompleted / f.length) * 1000) / 10 : 100;
    return `<tr><td>${done ? `<a href="/t/${esc(t.hashString)}/file/${i}" download>${esc(f.name)}</a>` : esc(f.name)}</td><td class="num nowrap">${esc(fmtSize(f.length))}</td><td class="num">${pct}%</td></tr>`;
  }).join('');
  const b = `/t/${esc(t.hashString)}`;
  return shell(t.name, 'list', `${flash(flashMsg, flashKind)}
<div class="cl-box">
  <div class="cl-box-title">${esc(t.name)}</div>
  <div class="cl-box-body">
    <div class="dt-bar ${st.kind}"><i style="width:${Math.floor(t.percentDone * 1000) / 10}%"></i></div>
    <table class="dt-facts"><tbody>
      <tr><th>State</th><td><span class="dt-state ${st.kind}">${esc(st.text)}</span></td></tr>
      <tr><th>Size</th><td>${esc(fmtSize(t.sizeWhenDone))} (${Math.floor(t.percentDone * 1000) / 10}% done)</td></tr>
      <tr><th>Shared</th><td>${esc(fmtSize(t.uploadedEver))} (ratio ${t.uploadRatio >= 0 ? t.uploadRatio.toFixed(2) : '0'})</td></tr>
      <tr><th>Added</th><td>${esc(fmtTime(new Date(t.addedDate * 1000)))}${owner ? ` by ${esc(owner)}` : ''}</td></tr>
      ${t.doneDate ? `<tr><th>Finished</th><td>${esc(ago(new Date(t.doneDate * 1000)))}</td></tr>` : ''}
      <tr><th>Saved in</th><td>Downloads${esc(String(t.downloadDir || '').replace(config.DOWNLOAD_DIR, '').replace(/^\/?/, '/'))}</td></tr>
      ${t.comment ? `<tr><th>Comment</th><td>${esc(t.comment.slice(0, 300))}</td></tr>` : ''}
    </tbody></table>
    ${mine ? `<div class="dt-row">${t.status === 0 ? postButton(`${b}/resume`, csrf, 'Resume', { cls: 'cl-btn cl-btn-primary' }) : postButton(`${b}/pause`, csrf, 'Pause', { cls: 'cl-btn' })}
      ${postButton(`${b}/remove`, csrf, 'Remove from the list', { cls: 'cl-btn', confirm: 'Remove it from the list? The downloaded files stay in the Downloads folder.' })}
      <form method="post" action="${b}/remove" class="dt-inline" data-confirm="Remove it and delete its downloaded files? This can't be undone.">${hidden(csrf)}<input type="hidden" name="files" value="1"><button class="cl-btn cl-btn-danger" type="submit">Remove and delete the files</button></form></div>` : ''}
  </div>
</div>
<div class="cl-box">
  <div class="cl-box-title">Files <span class="cl-small cl-muted">&middot; finished files can be downloaded to this device</span></div>
  ${files ? `<table class="cl-table"><thead><tr><th>Name</th><th class="num">Size</th><th class="num">Done</th></tr></thead><tbody>${files}</tbody></table>` : '<div class="cl-box-body cl-muted">The list of files arrives once the download has found other computers.</div>'}
</div>
<p><a href="/">&lsaquo; All downloads</a></p>`, { csrf, admin });
}

function settingsPage({ csrf, settings, engine, port, flashMsg, flashKind }) {
  return shell('Settings', 'settings', `${flash(flashMsg, flashKind)}
<form method="post" action="/settings" class="cl-box">
  ${hidden(csrf)}
  <div class="cl-box-title">Speed and sharing</div>
  <div class="cl-box-body">
    <label class="cl-field"><span>Download limit:</span><input class="cl-input dt-num" type="number" name="downLimit" min="0" max="1000000" value="${esc(settings.downLimit)}"> KB/s <span class="cl-small cl-muted">(0 = no limit)</span></label>
    <label class="cl-field"><span>Upload limit:</span><input class="cl-input dt-num" type="number" name="upLimit" min="0" max="1000000" value="${esc(settings.upLimit)}"> KB/s <span class="cl-small cl-muted">(0 = no limit)</span></label>
    <label class="cl-field"><span>Stop sharing at ratio:</span><input class="cl-input dt-num" type="number" name="ratio" min="0" max="100" step="0.1" value="${esc(settings.ratio)}"> <span class="cl-small cl-muted">(shared &divide; downloaded; 0 = keep sharing)</span></label>
    <label class="dt-check"><input type="checkbox" name="everyoneSees" value="1"${settings.everyoneSees ? ' checked' : ''}> Everyone sees everyone's downloads <span class="cl-small cl-muted">(otherwise people see only their own; administrators see all)</span></label>
    <p><button class="cl-btn cl-btn-primary" type="submit">Save</button></p>
  </div>
</form>
<div class="cl-box">
  <div class="cl-box-title">The download engine</div>
  <div class="cl-box-body">
    <table class="dt-facts"><tbody>
      <tr><th>Transmission</th><td>${engine.running ? `Running${engine.version ? ` (version ${esc(engine.version)})` : ''}` : esc(engine.error || 'Starting')}</td></tr>
      <tr><th>Port for other computers</th><td>${esc(config.PEER_PORT)} (TCP and UDP) &middot; ${port === true ? 'open from the internet' : port === false ? 'not open from the internet: downloads still work, a little slower. Forward this port to the server on your router to open it.' : 'not checked'}</td></tr>
      <tr><th>Downloads folder</th><td>Downloads (on the server)</td></tr>
    </tbody></table>
  </div>
</div>`, { csrf, admin: true });
}

function activityPage({ csrf, log }) {
  const rows = log.map((l) => `<tr><td class="nowrap">${esc(fmtTime(l.at))}</td><td>${esc(l.text)}</td></tr>`).join('');
  return shell('Activity', 'activity', `<div class="cl-box"><div class="cl-box-title">Activity</div>
  ${rows ? `<table class="cl-table"><tbody>${rows}</tbody></table>` : '<div class="cl-box-body cl-muted">Nothing yet.</div>'}</div>`, { csrf, admin: true });
}

function errorPage({ csrf, admin, title, message }) {
  return shell(title, '', `${flash(message, 'error')}<p><a href="/">Back</a></p>`, { csrf, admin });
}

// The sign-in page design, used by lib/signin.js for its forms.
function signinPage(title, inner) {
  return page(title, `
<div class="cl-signin-page">
  <div class="cl-signin-brand">${brandHtml()}</div>
  <div class="cl-signin-card">
    <h1>${esc(title)}</h1>
    <div class="cl-box-body">${inner}</div>
  </div>
  <div class="cl-signin-foot">Downloads on your home server &middot; ${esc(BRAND)}</div>
</div>`);
}

module.exports = { signinPage, listPage, listHtml, torrentPage, settingsPage, activityPage, errorPage };
