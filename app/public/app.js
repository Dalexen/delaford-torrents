/* ===========================================================================
   app.js — the little scripting Torrents' pages use. The pages work
   without it (magnet links; a .torrent file needs it).
     • Choosing a .torrent file reads it here and sends it with the form.
     • The Downloads list refreshes itself every 4 seconds.
   "Are you sure?" questions come from dialog.js (forms with data-confirm).
   =========================================================================== */
(function () {
  'use strict';
  var file = document.getElementById('torrent-file');
  if (file) {
    file.addEventListener('change', function () {
      var f = file.files[0];
      if (!f) return;
      if (f.size > 5 * 1024 * 1024) { document.getElementById('torrent-name').textContent = 'That file is too big for a .torrent file.'; return; }
      var r = new FileReader();
      r.onload = function () {
        var s = String(r.result);
        document.getElementById('metainfo').value = s.slice(s.indexOf(',') + 1);   // drop "data:...;base64,"
        document.getElementById('torrent-name').textContent = f.name;
        document.getElementById('add-form').submit();
      };
      r.readAsDataURL(f);
    });
  }
  var list = document.getElementById('dl-list');
  if (list) {
    setInterval(function () {
      if (document.hidden || document.querySelector('.cl-dialog')) return;
      fetch(list.getAttribute('data-refresh'), { cache: 'no-store', credentials: 'same-origin' })
        .then(function (r) { return r.ok ? r.text() : null; })
        .then(function (html) { if (html && html.indexOf('<!DOCTYPE') < 0) list.innerHTML = html; })
        .catch(function () { /* try again next time */ });
    }, 4000);
  }
}());
