// Airworthy admin: parse a Tradovate Orders export in the browser, preview it
// against the current live record, and commit data/live-record.json to GitHub.
(function () {
  'use strict';
  var A = window.AirworthyRecord;
  var REPO = 'EkantikCapitalAdvisors/ECFS', BRANCH = 'main', PATH = 'data/live-record.json';
  var API = 'https://api.github.com', KEY = 'airworthy-admin-token';
  var token = '', record = null, recordSha = null, pending = null;
  var $ = function (id) { return document.getElementById(id); };

  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { if (k === 'text') n.textContent = attrs[k]; else n.setAttribute(k, attrs[k]); });
    (kids || []).forEach(function (c) { n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  function say(id, msg, kind) { var s = $(id); s.textContent = msg; s.className = 'status' + (kind ? ' ' + kind : ''); }
  function show(id, on) { $(id).hidden = !on; }
  function pct(v) { return v === null || v === undefined ? '—' : A.pctText(v); }
  function today() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }

  function gh(path, opts) {
    opts = opts || {};
    var headers = { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token, 'X-GitHub-Api-Version': '2022-11-28' };
    if (opts.body) headers['Content-Type'] = 'application/json';
    return fetch(API + path, { method: opts.method || 'GET', headers: headers, body: opts.body, cache: 'no-store' }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (!r.ok) { var e = new Error(data.message || 'HTTP ' + r.status); e.status = r.status; throw e; }
        return data;
      });
    });
  }
  function fromB64(b64) { var bin = atob(b64.replace(/\s/g, '')); var bytes = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); return new TextDecoder().decode(bytes); }
  function toB64(text) { var bytes = new TextEncoder().encode(text), bin = ''; for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]); return btoa(bin); }
  function sha256(text) {
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(function (buf) {
      return Array.from(new Uint8Array(buf)).map(function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
    });
  }

  function loadRecord() {
    return gh('/repos/' + REPO + '/contents/' + PATH + '?ref=' + BRANCH).then(function (f) {
      record = A.validateRecord(JSON.parse(fromB64(f.content)));
      recordSha = f.sha;
      renderHistory();
      return record;
    });
  }

  // ---- 1 · sign in ----
  function signIn(t, remember) {
    token = t.trim();
    say('signin-status', 'Checking the token…');
    return loadRecord().then(function () {
      (remember ? localStorage : sessionStorage).setItem(KEY, token);
      if (!remember) localStorage.removeItem(KEY);
      show('signin', false); show('upload', true); show('history', true);
      $('who').textContent = 'Signed in. The live record runs ' + A.dayName(record.days[0][0]) + ' to ' + A.dayName(record.days[record.days.length - 1][0]) + ', last updated ' + A.dayName(record.updated) + '.';
      return gh('/user').then(function (u) { $('who').textContent = 'Signed in as ' + u.login + '. ' + $('who').textContent.replace(/^Signed in\. /, ''); }, function () {});
    }).catch(function (e) {
      token = ''; sessionStorage.removeItem(KEY); localStorage.removeItem(KEY);
      say('signin-status', e.status === 401 ? 'GitHub did not accept that token. Check it was copied in full and has not expired.'
        : e.status === 404 || e.status === 403 ? 'That token cannot read the ECFS repository. Give it access to ECFS with Contents: Read and write.'
        : e.code === 'record' || e instanceof SyntaxError ? 'Signed in, but the live record file is damaged (' + e.message + '). Ask for it to be repaired before uploading.'
        : 'Could not reach GitHub: ' + e.message, 'bad');
    });
  }
  $('signin-form').addEventListener('submit', function (e) { e.preventDefault(); signIn($('token').value, $('remember').checked); });

  // ---- 2 · upload ----
  function readFile(file) {
    if (!file) return;
    if (!/\.csv$/i.test(file.name)) { say('upload-status', 'Choose the CSV file Tradovate exports.', 'bad'); return; }
    var r = new FileReader();
    r.onload = function () { prepare(file.name, String(r.result)); };
    r.onerror = function () { say('upload-status', 'Could not read that file.', 'bad'); };
    r.readAsText(file);
  }
  $('file').addEventListener('change', function (e) { readFile(e.target.files[0]); });
  var drop = $('drop');
  ['dragenter', 'dragover'].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
  ['dragleave', 'drop'].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
  drop.addEventListener('drop', function (e) { readFile(e.dataTransfer.files[0]); });

  function prepare(name, text) {
    var parsed;
    try { parsed = A.parseOrders(text, record.account_units || 1); }
    catch (e) { say('upload-status', e.message || 'Could not read fills from that file.', 'bad'); show('check', false); show('publish', false); return; }
    var incoming = A.toPct(parsed.days, record.unit_usd, record.account_units || 1);
    var merged = A.mergeDays(record.days, incoming);
    sha256(text).then(function (hash) {
      pending = { name: name, hash: hash, parsed: parsed, merged: merged };
      say('upload-status', name + ' read: ' + parsed.fills + ' filled orders, ' + A.dayName(parsed.from) + ' to ' + A.dayName(parsed.to) + '.', 'good');
      renderCheck();
    });
  }

  // ---- 3 · check ----
  function renderCheck() {
    var p = pending.parsed, m = pending.merged, w = $('warnings');
    w.textContent = '';
    if (p.open.length) w.appendChild(el('p', { class: 'warn red', text: 'Still open at the end of the file: ' + p.open.map(function (o) { return o.contract + ' ' + (o.qty > 0 ? 'long ' : 'short ') + Math.abs(o.qty); }).join(', ') + '. Its profit or loss is not counted until it closes. Export again after it closes if you can.' }));
    if (p.autoLiq) w.appendChild(el('p', { class: 'warn', text: p.autoLiq + (p.autoLiq === 1 ? ' order was' : ' orders were') + ' an automatic liquidation by Tradovate (AutoLiq).' }));
    if (m.changed) w.appendChild(el('p', { class: 'warn red', text: m.changed + (m.changed === 1 ? ' day already on the record changes' : ' days already on the record change') + '. Check the rows marked "changed" before publishing.' }));
    if (record.days.length && p.from > record.days[0][0] && m.kept > 0) w.appendChild(el('p', { class: 'warn', text: 'This file starts on ' + A.dayName(p.from) + ', after the record starts. Earlier days stay as they are. If a position was open when the file starts, its result may be off: a full export from the start of the record avoids that.' }));
    var after = A.summarize(m.days);
    after.breaches.forEach(function (b) { w.appendChild(el('p', { class: 'warn red', text: b.period + ' loss limit reached: ' + b.label + ' (' + pct(b.pct) + '). Trading should have stopped for that period.' })); });
    if (!m.added && !m.changed) w.appendChild(el('p', { class: 'warn', text: 'Nothing new: every day in this file is already on the record with the same result.' }));

    var facts = $('facts'); facts.textContent = '';
    [[m.added, 'new days'], [m.changed, 'changed days'], [m.same, 'unchanged days'], [p.fills, 'filled orders']].forEach(function (f) {
      facts.appendChild(el('div', { class: 'fact' }, [el('b', { text: String(f[0]) }), el('span', { text: f[1] })]));
    });

    var t = $('days-table'); t.textContent = '';
    t.appendChild(el('thead', {}, [el('tr', {}, [el('th', { text: 'Day' }), el('th', { class: 'num', text: 'On the site now' }), el('th', { class: 'num', text: 'From this file' }), el('th', { class: 'num', text: 'One unit, est.' }), el('th', { text: 'Status' })])]));
    var tb = el('tbody');
    m.rows.slice().reverse().forEach(function (r) {
      tb.appendChild(el('tr', {}, [
        el('td', { text: A.dayName(r.date) }),
        el('td', { class: 'num' + (r.before < 0 ? ' neg' : ''), text: pct(r.before) }),
        el('td', { class: 'num' + (r.after < 0 ? ' neg' : ''), text: pct(r.after) }),
        el('td', { class: 'num' + (r.unit < 0 ? ' neg' : ''), text: r.unit === null ? '' : pct(r.unit) }),
        el('td', {}, [el('span', { class: 'tag ' + r.status, text: r.status })]),
      ]));
    });
    t.appendChild(tb);
    $('kept').textContent = m.kept ? m.kept + ' other day' + (m.kept === 1 ? '' : 's') + ' on the record ' + (m.kept === 1 ? 'is' : 'are') + ' not in this file and stay as they are.' : '';

    var a = $('after'); a.textContent = '';
    [[pct(after.totalPct), 'since ' + A.dayName(after.from)], [pct(after.unitTotalPct), 'one $' + record.unit_usd.toLocaleString('en-US') + ' unit, estimated'], [pct(after.worst.pct), 'worst day, ' + A.dayName(after.worst.date)], [after.up + ' of ' + after.n, 'days in profit'], [A.dayName(after.to), 'latest day']].forEach(function (f) {
      a.appendChild(el('div', { class: 'fact' }, [el('b', { text: f[0] }), el('span', { text: f[1] })]));
    });
    show('check', true); show('publish', true);
    $('publish-btn').disabled = !m.added && !m.changed;
    say('publish-status', '');
  }

  // ---- 4 · publish ----
  function publish() {
    if (!pending) return;
    var btn = $('publish-btn'); btn.disabled = true;
    say('publish-status', 'Publishing…');
    var p = pending.parsed, m = pending.merged;
    var next = JSON.parse(JSON.stringify(record));
    next.updated = today();
    next.days = m.days;
    next.uploads = (next.uploads || []).concat([{ at: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), file: pending.name, sha256: pending.hash, fills: p.fills, from: p.from, to: p.to, added: m.added, changed: m.changed }]);
    A.validateRecord(next);
    var body = JSON.stringify({
      message: 'Live record: ' + pending.name + ' (' + A.dayName(p.from) + ' to ' + A.dayName(p.to) + '; ' + m.added + ' new, ' + m.changed + ' changed)',
      content: toB64(A.serializeRecord(next)), sha: recordSha, branch: BRANCH,
    });
    gh('/repos/' + REPO + '/contents/' + PATH, { method: 'PUT', body: body }).then(function (res) {
      record = next; recordSha = res.content.sha; pending = null;
      renderHistory();
      show('check', false);
      var s = $('publish-status'); s.className = 'status good'; s.textContent = 'Published. The public page rebuilds in about two minutes. ';
      s.appendChild(el('a', { href: res.commit.html_url, target: '_blank', rel: 'noopener', text: 'See the commit' }));
      s.appendChild(document.createTextNode(' · '));
      s.appendChild(el('a', { href: 'https://github.com/' + REPO + '/actions/workflows/airworthy-record.yml', target: '_blank', rel: 'noopener', text: 'Watch the rebuild' }));
      $('file').value = '';
      say('upload-status', 'Upload the next file when you have it.');
    }).catch(function (e) {
      if (e.status === 409 || e.status === 422) {
        say('publish-status', 'The record changed since you loaded it. Reloaded it: check the preview again, then publish.', 'bad');
        var again = pending;
        loadRecord().then(function () { pending = null; var merged = A.mergeDays(record.days, A.toPct(again.parsed.days, record.unit_usd, record.account_units || 1)); pending = { name: again.name, hash: again.hash, parsed: again.parsed, merged: merged }; renderCheck(); say('publish-status', 'The record changed since you loaded it. The preview now uses the latest record: check it, then publish.', 'bad'); });
      } else if (e.status === 403 || e.status === 404) {
        say('publish-status', 'This token can read the site but cannot change it. Give it Contents: Read and write on ECFS.', 'bad'); btn.disabled = false;
      } else if (e.status === 401) {
        say('publish-status', 'The token has expired or was revoked. Reload the page and sign in again.', 'bad');
      } else {
        say('publish-status', 'Publishing failed: ' + e.message + '. Nothing was changed. Try again.', 'bad'); btn.disabled = false;
      }
    });
  }
  $('publish-btn').addEventListener('click', publish);
  $('cancel-btn').addEventListener('click', function () { pending = null; $('file').value = ''; show('check', false); show('publish', false); say('upload-status', ''); });

  // ---- history ----
  function renderHistory() {
    var t = $('history-table'); t.textContent = '';
    t.appendChild(el('thead', {}, [el('tr', {}, [el('th', { text: 'Uploaded' }), el('th', { text: 'File' }), el('th', { text: 'Covers' }), el('th', { class: 'num', text: 'New' }), el('th', { class: 'num', text: 'Changed' })])]));
    var tb = el('tbody');
    (record.uploads || []).slice().reverse().forEach(function (u) {
      tb.appendChild(el('tr', {}, [
        el('td', { text: new Date(u.at).toLocaleString() }),
        el('td', { text: u.file, title: 'SHA-256 ' + u.sha256 }),
        el('td', { text: A.dayName(u.from) + ' to ' + A.dayName(u.to) }),
        el('td', { class: 'num', text: String(u.added) }),
        el('td', { class: 'num', text: String(u.changed) }),
      ]));
    });
    t.appendChild(tb);
  }

  // Resume a remembered session.
  var saved = sessionStorage.getItem(KEY) || localStorage.getItem(KEY);
  if (saved) signIn(saved, !!localStorage.getItem(KEY));
})();
