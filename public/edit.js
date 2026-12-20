// 編集画面：だれでも直せる。保存すると変更の記録が残り、いつでも前の版に戻せる。
(function () {
  'use strict';
  var S = window.Schedule;
  var ORIG = null, DATA = null, BASE = window.ODEKAKE_API || '', API = !!BASE;
  function api(path) { return BASE + '/api/' + path; }
  var $ = function (id) { return document.getElementById(id); };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function venue(id) { return DATA.venues.find(function (v) { return v.id === id; }); }
  function origOf(list, id) { return (ORIG[list] || []).find(function (x) { return x.id === id; }); }
  function fmtAt(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    return d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  // ---------- 読み込み ----------
  function load() {
    return (API ? fetch(api('data'), { cache: 'no-store' }) : Promise.reject()).then(function (r) {
      if (!r.ok) throw new Error();
      return r.json();
    }).catch(function () {
      API = false;
      return fetch('data/gatherings.json', { cache: 'no-store' }).then(function (r) { return r.json(); });
    }).then(function (d) {
      ORIG = d; DATA = clone(d);
      try { var saved = localStorage.getItem('draft:' + (d.version || 'seed')); if (saved) { DATA = JSON.parse(saved); } } catch (e) { /* なくてもよい */ }
      renderG(); renderV(); dirty();
      if (!API) status('いまは保存できません（保存の仕組みにつながっていません）。', false);
    });
  }

  function dirty() {
    var changed = !same(ORIG, DATA);
    $('savebar').classList.toggle('show', changed);
    try {
      if (changed) localStorage.setItem('draft:' + (ORIG.version || 'seed'), JSON.stringify(DATA));
      else localStorage.removeItem('draft:' + (ORIG.version || 'seed'));
    } catch (e) { /* なくてもよい */ }
  }
  function status(t, ok) { var s = $('status'); s.textContent = t; s.className = ok ? 'ok' : 'ng'; $('savebar').classList.add('show'); }

  // ---------- 集まり ----------
  function summaryG(g) {
    var v = venue(g.venue_id);
    var tags = '';
    if (g.hidden) tags += '<span class="tag warn">印刷に出さない</span>';
    if (!g.rules.length) tags += '<span class="tag warn">不定期</span>';
    if (g.venue_inferred) tags += '<span class="tag">場所は推定※</span>';
    return '<b>' + esc(g.name) + '</b><span class="meta">' + esc(S.rulesLabel(g)) + '　' + esc(S.timeText(g)) + '　' +
      esc(v ? (v.pin ? v.pin + ' ' : '') + v.name : '場所なし') + '　' + esc(g.fee) + '</span>' + tags;
  }

  function dowChecks(name, sel, multi) {
    return S.WEEK_ORDER.map(function (d) {
      var on = multi ? sel.indexOf(d) >= 0 : sel === d;
      return '<label><input type="' + (multi ? 'checkbox' : 'radio') + '" name="' + name + '" value="' + d + '"' + (on ? ' checked' : '') + '>' + S.DOW[d] + '</label>';
    }).join('');
  }

  function ruleHtml(r, i, gid) {
    var n = gid + '-r' + i;
    var body = r.type === 'weekly'
      ? '<div class="checks" data-k="dows">' + dowChecks(n + 'd', r.dows || [], true) + '</div>'
      : '<div class="checks" data-k="nth">' + [1, 2, 3, 4, 5].map(function (k) {
          return '<label><input type="checkbox" value="' + k + '"' + ((r.nth || []).indexOf(k) >= 0 ? ' checked' : '') + '>第' + k + '</label>';
        }).join('') + '</div><div class="checks" data-k="dow">' + dowChecks(n + 'w', r.dow, false) + '</div>';
    return '<div class="rule" data-i="' + i + '"><select data-k="type" aria-label="決まりの種類"><option value="weekly"' + (r.type === 'weekly' ? ' selected' : '') + '>毎週</option><option value="nth"' + (r.type === 'nth' ? ' selected' : '') + '>第◯曜日</option></select>' +
      body + '<button type="button" class="danger" data-act="delrule">この決まりを消す</button></div>';
  }

  function formG(g) {
    var vopts = '<option value="">場所なし・決まっていない</option>' + DATA.venues.map(function (v) {
      return '<option value="' + esc(v.id) + '"' + (v.id === g.venue_id ? ' selected' : '') + '>' + esc((v.pin ? v.pin + ' ' : '') + v.name + '（' + v.addr + '）') + '</option>';
    }).join('');
    var months = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(function (m) {
      return '<label><input type="checkbox" value="' + m + '"' + ((g.months_off || []).indexOf(m) >= 0 ? ' checked' : '') + '>' + m + '月</label>';
    }).join('');
    return '<div class="form">' +
      '<label class="f wide">名前<input type="text" data-k="name" value="' + esc(g.name) + '"></label>' +
      '<label class="f">場所<select data-k="venue_id">' + vopts + '</select></label>' +
      '<div class="checks" style="align-self:end"><label><input type="checkbox" data-k="venue_inferred"' + (g.venue_inferred ? ' checked' : '') + '>場所は推定（元の資料に書かれていない）</label></div>' +
      '<label class="f">始まる時間（例 9:30）<input type="text" inputmode="numeric" data-k="start" value="' + esc(g.start) + '"></label>' +
      '<label class="f">終わる時間（なければ空）<input type="text" inputmode="numeric" data-k="end" value="' + esc(g.end) + '"></label>' +
      '<label class="f">会費（無料なら「無料」）<input type="text" data-k="fee" value="' + esc(g.fee) + '"></label>' +
      '<fieldset class="wide"><legend>開催の決まり</legend><div data-k="rules">' + (g.rules || []).map(function (r, i) { return ruleHtml(r, i, g.id); }).join('') + '</div>' +
      '<div class="row"><button type="button" data-act="addweekly">＋ 毎週</button><button type="button" data-act="addnth">＋ 第◯曜日</button><span class="muted">決まりがないと「不定期」になり、2枚目・3枚目には出ません。</span></div></fieldset>' +
      '<fieldset class="wide"><legend>休む月</legend><div class="checks" data-k="months_off">' + months + '</div></fieldset>' +
      '<label class="f wide">内容（3枚目のカードに出ます）<textarea data-k="desc">' + esc(g.desc) + '</textarea></label>' +
      '<label class="f wide">時間の補足（例 夏 8:30〜　冬 9:00〜。3枚目に出ます）<input type="text" data-k="time_note" value="' + esc(g.time_note || '') + '"></label>' +
      '<label class="f wide">参加の条件（例 鈴の会（老人クラブ）に入会必要。「要入会」の札が付きます）<input type="text" data-k="join" value="' + esc(g.join || '') + '"></label>' +
      '<label class="f wide">メモ（印刷には出ません）<textarea data-k="note">' + esc(g.note) + '</textarea></label>' +
      '<div class="row wide"><label class="checks"><input type="checkbox" data-k="show"' + (g.hidden ? '' : ' checked') + '>印刷に出す</label>' +
      '<button type="button" data-act="revert">この集まりの変更をやめる</button><button type="button" class="danger" data-act="delete">この集まりを消す</button></div>' +
      '</div>';
  }

  function renderG() {
    var q = $('q').value.trim();
    var showHidden = $('showHidden').checked;
    var html = DATA.gatherings.filter(function (g) {
      if (g.hidden && !showHidden) return false;
      if (!q) return true;
      var v = venue(g.venue_id);
      return (g.name + ' ' + (v ? v.name + v.addr : '') + ' ' + g.desc).indexOf(q) >= 0;
    }).map(function (g) {
      var changed = !same(g, origOf('gatherings', g.id));
      return '<details class="item' + (changed ? ' changed' : '') + (g.hidden ? ' off' : '') + '" data-id="' + esc(g.id) + '"><summary>' + summaryG(g) + '</summary></details>';
    }).join('');
    $('gList').innerHTML = html || '<p class="muted">見つかりません。</p>';
  }

  function readRules(el) {
    return Array.prototype.map.call(el.querySelectorAll('.rule'), function (r) {
      var type = r.querySelector('[data-k=type]').value;
      if (type === 'weekly') {
        var d = r.querySelector('[data-k=dows]');
        return { type: 'weekly', dows: d ? checked(d) : [] };
      }
      var n = r.querySelector('[data-k=nth]'), w = r.querySelector('[data-k=dow] input:checked');
      return { type: 'nth', dow: w ? +w.value : 1, nth: n ? checked(n) : [] };
    });
  }
  function checked(box) { return Array.prototype.map.call(box.querySelectorAll('input:checked'), function (i) { return +i.value; }); }

  function updateG(det) {
    var g = DATA.gatherings.find(function (x) { return x.id === det.dataset.id; });
    var f = function (k) { return det.querySelector('[data-k=' + k + ']'); };
    g.name = f('name').value;
    g.venue_id = f('venue_id').value || null;
    g.venue_inferred = f('venue_inferred').checked;
    g.start = f('start').value.trim().replace('：', ':');
    g.end = f('end').value.trim().replace('：', ':');
    g.fee = f('fee').value.trim();
    g.rules = readRules(f('rules'));
    g.months_off = checked(f('months_off'));
    g.desc = f('desc').value;
    g.time_note = f('time_note').value.trim();
    g.join = f('join').value.trim();
    g.note = f('note').value;
    g.hidden = !f('show').checked;
    det.querySelector('summary').innerHTML = summaryG(g);
    det.classList.toggle('changed', !same(g, origOf('gatherings', g.id)));
    det.classList.toggle('off', g.hidden);
    dirty();
  }

  function onGClick(e) {
    var btn = e.target.closest('button[data-act]');
    if (!btn) return;
    var det = btn.closest('details');
    var g = DATA.gatherings.find(function (x) { return x.id === det.dataset.id; });
    var act = btn.dataset.act;
    if (act === 'addweekly' || act === 'addnth') {
      updateG(det);
      g.rules.push(act === 'addweekly' ? { type: 'weekly', dows: [] } : { type: 'nth', dow: 1, nth: [] });
    } else if (act === 'delrule') {
      updateG(det);
      g.rules.splice(+btn.closest('.rule').dataset.i, 1);
    } else if (act === 'revert') {
      var o = origOf('gatherings', g.id);
      if (o) Object.assign(g, clone(o));
    } else if (act === 'delete') {
      if (!confirm('「' + g.name + '」を消しますか？（保存するまでは元に戻せます。保存したあとも、変更の記録から戻せます）')) return;
      DATA.gatherings = DATA.gatherings.filter(function (x) { return x !== g; });
      det.remove(); dirty(); return;
    }
    det.querySelector('.form').outerHTML = formG(g);
    updateG(det);
  }

  // ---------- 場所 ----------
  function summaryV(v) {
    var n = DATA.gatherings.filter(function (g) { return g.venue_id === v.id; }).length;
    return '<b>' + esc((v.pin ? v.pin + '　' : '') + v.name) + '</b><span class="meta">' + esc(v.addr) + '　' + esc(v.area || '') + (v.dist_m ? '　約' + v.dist_m + 'm' : '') + '　集まり ' + n + '件</span>' +
      (v.pin && v.x == null ? '<span class="tag warn">地図の位置がない</span>' : '') + (!v.pin ? '<span class="tag">地図に出さない</span>' : '');
  }
  function formV(v) {
    var dots = DATA.venues.filter(function (o) { return o !== v && o.x != null; }).map(function (o) {
      return '<span class="dot other" style="left:' + ((o.x + 15) / 2) + 'px;top:' + ((o.y + 15) / 2) + 'px"></span>';
    }).join('');
    var me = v.x != null ? '<span class="dot" style="left:' + ((v.x + 15) / 2) + 'px;top:' + ((v.y + 15) / 2) + 'px"></span>' : '';
    return '<div class="form">' +
      '<div style="display:flex;flex-direction:column;gap:12px">' +
      '<label class="f">名前<input type="text" data-k="name" value="' + esc(v.name) + '"></label>' +
      '<label class="f">住所<input type="text" data-k="addr" value="' + esc(v.addr) + '"></label>' +
      '<label class="f">地区<input type="text" data-k="area" value="' + esc(v.area) + '"></label>' +
      '<label class="f">地図の番号（地図に出さないなら空）<input type="number" min="1" max="99" data-k="pin" value="' + (v.pin == null ? '' : v.pin) + '"></label>' +
      '<label class="f">病院からの直線距離（m）<input type="number" min="0" step="50" data-k="dist_m" value="' + (v.dist_m == null ? '' : v.dist_m) + '"></label>' +
      '<div class="row"><button type="button" data-act="revert">この場所の変更をやめる</button><button type="button" class="danger" data-act="delete">この場所を消す</button></div>' +
      '</div><div><p class="muted" style="margin:0 0 6px">地図の位置：押したところに印が付きます</p><div class="pinmap" data-act="place"><img src="map.svg" alt="">' + dots + me + '</div></div>' +
      '</div>';
  }
  function renderV() {
    $('vList').innerHTML = DATA.venues.slice().sort(function (a, b) { return (a.pin || 99) - (b.pin || 99) || (a.id < b.id ? -1 : 1); }).map(function (v) {
      var changed = !same(v, origOf('venues', v.id));
      return '<details class="item' + (changed ? ' changed' : '') + '" data-id="' + esc(v.id) + '"><summary>' + summaryV(v) + '</summary></details>';
    }).join('');
  }
  function updateV(det) {
    var v = venue(det.dataset.id);
    var f = function (k) { return det.querySelector('[data-k=' + k + ']'); };
    var num = function (s) { return s.trim() === '' ? null : Number(s); };
    v.name = f('name').value; v.addr = f('addr').value; v.area = f('area').value;
    v.pin = num(f('pin').value); v.dist_m = num(f('dist_m').value);
    det.querySelector('summary').innerHTML = summaryV(v);
    det.classList.toggle('changed', !same(v, origOf('venues', v.id)));
    dirty();
  }
  function onVClick(e) {
    var det = e.target.closest('details');
    if (!det) return;
    var v = venue(det.dataset.id);
    var map = e.target.closest('.pinmap');
    if (map) {
      var r = map.getBoundingClientRect();
      v.x = Math.round((e.clientX - r.left) * 2 - 15);
      v.y = Math.round((e.clientY - r.top) * 2 - 15);
      det.querySelector('.form').outerHTML = formV(v); updateV(det); return;
    }
    var btn = e.target.closest('button[data-act]');
    if (!btn) return;
    if (btn.dataset.act === 'revert') {
      var o = origOf('venues', v.id); if (o) Object.assign(v, clone(o));
    } else if (btn.dataset.act === 'delete') {
      var used = DATA.gatherings.filter(function (g) { return g.venue_id === v.id; });
      if (used.length) { alert('この場所を使っている集まりが ' + used.length + ' 件あります。先に集まりの場所を変えてください。'); return; }
      if (!confirm('「' + v.name + '」を消しますか？')) return;
      DATA.venues = DATA.venues.filter(function (x) { return x !== v; }); det.remove(); dirty(); return;
    }
    det.querySelector('.form').outerHTML = formV(v); updateV(det);
  }

  function newId(prefix, list) {
    var i = 1; while (list.some(function (x) { return x.id === prefix + i; })) i++;
    return prefix + i;
  }

  // ---------- 保存 ----------
  function saveAll() {
    var author = $('author').value.trim();
    if (!/[A-Za-z]/.test(author)) { status('直した人のイニシャル（例 TA）を書いてください。', false); $('author').focus(); return; }
    if (!API) { status('いまは保存できません（保存の仕組みにつながっていません）。', false); return; }
    $('save').disabled = true; status('保存しています…', true);
    try { localStorage.setItem('author', author); } catch (e) { /* なくてもよい */ }
    fetch(api('data'), {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: DATA, author: author, message: $('message').value.trim(), base_version: ORIG.version || 'seed' }),
    }).then(function (r) { return r.json().then(function (b) { return { ok: r.ok, b: b }; }); })
      .then(function (res) {
        $('save').disabled = false;
        if (!res.ok) { status(res.b.error || '保存できませんでした。', false); return; }
        try { localStorage.removeItem('draft:' + (ORIG.version || 'seed')); } catch (e) { /* なくてもよい */ }
        DATA.version = res.b.version; DATA.updated_at = res.b.updated_at;
        ORIG = clone(DATA); $('message').value = '';
        renderG(); renderV(); loadHistory();
        status('保存しました。印刷ページにすぐ反映されます。', true);
        setTimeout(function () { if (same(ORIG, DATA)) $('savebar').classList.remove('show'); }, 2500);
      }).catch(function () { $('save').disabled = false; status('保存できませんでした。インターネットにつながっているか確かめてください。', false); });
  }

  // ---------- 変更の記録 ----------
  function loadHistory() {
    if (!API) { $('hList').innerHTML = '<tr><td colspan="3">保存の仕組みにつながっていないため、記録はまだありません。</td></tr>'; return; }
    fetch(api('history'), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (list) {
      if (!list.length) { $('hList').innerHTML = '<tr><td colspan="3">まだ一度も保存されていません。</td></tr>'; return; }
      $('hList').innerHTML = list.map(function (h, i) {
        return '<tr><td>' + esc(fmtAt(h.at)) + (i === 0 ? '<br><span class="tag">いまの版</span>' : '') + '</td><td>' + esc(h.message) + '</td><td>' +
          (i === 0 ? '' : '<button type="button" data-id="' + esc(h.id) + '" data-at="' + esc(fmtAt(h.at)) + '">この版に戻す</button>') + '</td></tr>';
      }).join('');
    }).catch(function () { $('hList').innerHTML = '<tr><td colspan="3">読み込めませんでした。</td></tr>'; });
  }
  function onRestore(e) {
    var b = e.target.closest('button[data-id]'); if (!b) return;
    var author = $('author').value.trim() || (function () { try { return localStorage.getItem('author') || ''; } catch (x) { return ''; } })();
    author = prompt(b.dataset.at + ' の版に戻します。あなたのイニシャル（例 TA）を書いてください。', author);
    if (!author) return;
    fetch(api('restore'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: b.dataset.id, author: author }) })
      .then(function (r) { return r.json().then(function (x) { return { ok: r.ok, b: x }; }); })
      .then(function (res) {
        if (!res.ok) { alert(res.b.error || '戻せませんでした。'); return; }
        alert('戻しました。'); location.reload();
      });
  }

  // ---------- 修正のお願い ----------
  function loadReports() {
    if (!API) { $('rList').innerHTML = '<tr><td colspan="3">保存の仕組みにつながっていないため、表示できません。</td></tr>'; return; }
    fetch(api('reports'), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (list) {
      var open = list.filter(function (x) { return !x.done; }).length;
      $('repCount').textContent = open ? '（' + open + '件）' : '';
      $('rList').innerHTML = list.length ? list.map(function (x) {
        return '<tr' + (x.done ? ' style="opacity:.55"' : '') + '><td>' + esc(fmtAt(x.at)) + '</td><td style="white-space:pre-wrap">' + esc(x.text) + '</td><td>' +
          '<button type="button" data-rid="' + esc(x.id) + '" data-done="' + (x.done ? '0' : '1') + '">' + (x.done ? '未対応にもどす' : '対応した') + '</button></td></tr>';
      }).join('') : '<tr><td colspan="3">届いているものはありません。</td></tr>';
    }).catch(function () { $('rList').innerHTML = '<tr><td colspan="3">読み込めませんでした。</td></tr>'; });
  }
  function onReport(e) {
    var b = e.target.closest('button[data-rid]'); if (!b) return;
    fetch(api('reports/done'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: b.dataset.rid, done: b.dataset.done === '1' }) })
      .then(loadReports);
  }

  // ---------- つなぐ ----------
  document.addEventListener('DOMContentLoaded', function () {
    try { $('author').value = localStorage.getItem('author') || ''; } catch (e) { /* なくてもよい */ }
    document.querySelectorAll('nav.tabs button').forEach(function (b) {
      b.addEventListener('click', function () {
        document.querySelectorAll('nav.tabs button').forEach(function (x) { x.setAttribute('aria-selected', x === b ? 'true' : 'false'); });
        ['g', 'v', 'h', 'r'].forEach(function (t) { $('tab-' + t).hidden = t !== b.dataset.tab; });
        if (b.dataset.tab === 'h') loadHistory();
        if (b.dataset.tab === 'r') loadReports();
      });
    });
    $('gList').addEventListener('toggle', function (e) {
      var det = e.target; if (!det.open || det.querySelector('.form')) return;
      det.insertAdjacentHTML('beforeend', formG(DATA.gatherings.find(function (x) { return x.id === det.dataset.id; })));
    }, true);
    $('vList').addEventListener('toggle', function (e) {
      var det = e.target; if (!det.open || det.querySelector('.form')) return;
      det.insertAdjacentHTML('beforeend', formV(venue(det.dataset.id)));
    }, true);
    $('gList').addEventListener('input', function (e) { var d = e.target.closest('details'); if (d && e.target.closest('.form')) updateG(d); });
    $('gList').addEventListener('change', function (e) {
      var d = e.target.closest('details'); if (!d || !e.target.closest('.form')) return;
      if (e.target.dataset.k === 'type') {
        updateG(d);
        var g = DATA.gatherings.find(function (x) { return x.id === d.dataset.id; });
        d.querySelector('.form').outerHTML = formG(g);
      }
      updateG(d);
    });
    $('gList').addEventListener('click', onGClick);
    $('vList').addEventListener('input', function (e) { var d = e.target.closest('details'); if (d && e.target.closest('.form')) updateV(d); });
    $('vList').addEventListener('click', onVClick);
    $('q').addEventListener('input', renderG);
    $('showHidden').addEventListener('change', renderG);
    $('addG').addEventListener('click', function () {
      var g = { id: newId('new-', DATA.gatherings), name: '新しい集まり', venue_id: null, venue_inferred: false, rules: [{ type: 'weekly', dows: [] }], start: '', end: '', fee: '無料', desc: '', time_note: '', join: '', note: '', months_off: [], hidden: false, source: { pdf: 'manual' } };
      DATA.gatherings.unshift(g); $('q').value = ''; renderG(); dirty();
      var det = $('gList').querySelector('details'); det.open = true; det.scrollIntoView({ block: 'start' });
    });
    $('addV').addEventListener('click', function () {
      var v = { id: newId('v-new-', DATA.venues), name: '新しい場所', addr: '', area: '', pin: null, x: null, y: null, dist_m: null };
      DATA.venues.push(v); renderV(); dirty();
      var det = $('vList').querySelector('[data-id="' + v.id + '"]'); det.open = true; det.scrollIntoView({ block: 'start' });
    });
    $('save').addEventListener('click', saveAll);
    $('discard').addEventListener('click', function () {
      if (!confirm('保存していない変更をすべてやめますか？')) return;
      DATA = clone(ORIG); renderG(); renderV(); dirty(); $('status').textContent = '';
    });
    $('hList').addEventListener('click', onRestore);
    $('rList').addEventListener('click', onReport);
    window.addEventListener('beforeunload', function (e) { if (DATA && !same(ORIG, DATA)) { e.preventDefault(); e.returnValue = ''; } });
    load().then(loadReports);
  });
})();
