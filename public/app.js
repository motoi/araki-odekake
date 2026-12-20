// 印刷ページ：データを読み込み、選んだ日付で3枚のA3シートを組み立てる。
(function () {
  'use strict';
  var S = window.Schedule;
  var DATA = null;

  // ---------- 小道具 ----------
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function ymd(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function parseYmd(s) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; }
  function jpDate(d) { return (d.getMonth() + 1) + '月' + d.getDate() + '日（' + S.DOW[d.getDay()] + '）'; }
  function longDate(d) { return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + S.DOW[d.getDay()] + '曜日'; }
  function addDays(d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; }

  function venueOf(g) { return DATA.venues.find(function (v) { return v.id === g.venue_id; }) || null; }
  function pinHtml(n, size) { return n ? '<span class="pin pin-' + size + '">' + esc(n) + '</span>' : ''; }
  function feeHtml(g) { return S.isFree(g) ? '<span class="free">無料</span>' : '<span class="fee">' + esc(g.fee) + '</span>'; }
  function placeName(g) {
    var v = venueOf(g);
    if (!v) return '場所は支援センターへ';
    return v.name + (g.venue_inferred ? '※' : '');
  }
  // 参加の条件（例：鈴の会への入会が必要）。小さい欄では「要入会」の札だけ出し、凡例で説明する
  function joinTag(g) { return g.join ? '<span class="join">要入会</span>' : ''; }
  function joinLegend() {
    var seen = [];
    visible().forEach(function (g) { if (g.join && seen.indexOf(g.join) < 0) seen.push(g.join); });
    return seen.length ? '<div><span class="join">要入会</span>' + esc(seen.join('、')) + '</div>' : '';
  }
  function extraHtml(g, cls) {
    var x = '';
    if (g.time_note) x += '<div class="' + cls + '-tn">' + esc(g.time_note) + '</div>';
    if (g.join) x += '<div class="' + cls + '-join"><span class="join">要入会</span>' + esc(g.join) + '</div>';
    return x;
  }
  function walkMin(m) { return Math.max(1, Math.round(m / 60)); }
  // 車の目安：直線距離の1.3倍の道のりを、信号待ちこみで分速300m（時速18km）として
  function carMin(m) { return Math.max(1, Math.round(m * 1.3 / 300)); }
  function moveText(m) { return '歩いて約' + walkMin(m) + '分・車で約' + carMin(m) + '分'; }
  var Q = new URLSearchParams(location.search);
  function visible() { return DATA.gatherings.filter(function (g) { return !g.hidden; }); }
  function sourceLine() {
    return DATA.sources.map(function (s) { return '「' + s.name + '」'; }).join('') + '（' +
      DATA.sources[0].edition.replace(/^(\d+)-0?(\d+)-0?(\d+)$/, '$1年$2月$3日') + '版）';
  }

  var stamp = '';
  function head(no, kicker, title, legend, date) {
    stamp = date.getFullYear() + '年' + (date.getMonth() + 1) + '月' + date.getDate() + '日 印刷';
    var lg = '';
    if (legend === 'map') {
      lg = '<div><span class="here"></span>この病院</div><div>' + pinHtml(3, 28) + '集まりの場所</div>' + joinLegend();
    } else {
      lg = '<div>' + pinHtml(3, 28) + '地図の番号</div><div><span class="free" style="font-size:18px;padding:2px 10px;border-radius:8px">無料</span>お金がかからない</div>' + joinLegend();
    }
    return '<div class="s-head"><div class="s-no">' + no + '</div>' +
      '<div class="s-titles"><div class="s-kicker">' + esc(kicker) + '</div><h1 class="s-title">' + esc(title) + '</h1></div>' +
      '<div class="s-right"><div class="s-stamp">' + stamp + '</div><div class="s-legend">' + lg + '</div></div></div>';
  }

  var TEL_ICON = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#1a1a1a" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"></path></svg>';

  function foot(label, src) {
    // 相談先：どこが責任を持っているか（センター名）と電話番号を大きく
    return '<div class="s-foot"><div class="s-tel"><div class="ic">' + TEL_ICON + '<span class="lab">相談先</span></div>' +
      '<span class="org">' + esc(DATA.center.name) + '</span>' +
      '<span class="num">' + esc(DATA.center.tel) + '</span></div>' +
      '<p class="s-src">' + esc(src) + '</p></div>';
  }


  // ---------- 1枚目 地図と場所 ----------
  function sheetMap(date) {
    var groups = {};
    DATA.venues.forEach(function (v) {
      if (!v.pin) return;
      var g = groups[v.pin] || (groups[v.pin] = { pin: v.pin, x: v.x, y: v.y, names: [], addr: v.addr, dist: v.dist_m, ids: [] });
      if (g.names.indexOf(v.name) < 0) g.names.push(v.name);
      g.ids.push(v.id);
    });
    var list = Object.keys(groups).map(function (k) { return groups[k]; }).sort(function (a, b) { return a.pin - b.pin; });
    var vis = visible();
    list.forEach(function (p) {
      p.acts = vis.filter(function (g) { return p.ids.indexOf(g.venue_id) >= 0; }).map(function (g) {
        var lab = S.rulesLabel(g, true);
        return '<span class="act"><b>' + esc(g.name) + '</b>' + joinTag(g) + (lab ? '<span class="when">' + esc(lab) + '</span>' : '') + '</span>';
      });
    });
    list = list.filter(function (p) { return p.acts.length; });

    var pins = list.map(function (p) {
      return '<span class="pin map-pin" style="left:' + p.x + 'px;top:' + p.y + 'px">' + p.pin + '</span>';
    }).join('');

    function place(p) {
      return '<div class="place">' + pinHtml(p.pin, 34) + '<div class="place-main"><div class="place-top"><span class="place-name">' + esc(p.names.join('・')) + '</span>' +
        (p.dist ? '<span class="place-dist">歩いて約' + walkMin(p.dist) + '分<br>車で約' + carMin(p.dist) + '分</span>' : '') + '</div>' +
        '<div class="place-addr">' + esc(p.addr) + '</div><div class="place-acts">' + p.acts.join('') + '</div></div></div>';
    }
    var half = Math.ceil(list.length / 2);
    var nopin = vis.filter(function (g) { var v = venueOf(g); return !v || !v.pin; });
    var nopinHtml = nopin.length ? '<div class="nopin"><b>地図に番号がない集まり</b>' +
      esc(nopin.map(function (g) { return g.name; }).join('、')) + 'は、場所が決まっていないか、元の資料に書かれていません。</div>' : '';

    return '<section class="sheet" data-sheet="1">' +
      head(1, DATA.hospital + 'の帰りに寄れる　庚午の集まり', 'おでかけ地図', 'map', date) +
      '<div class="map-body">' +
      '<div class="map-box"><img src="map.svg" alt="庚午北・庚午中・庚午南の道路と線路の地図">' +
      '<div class="map-area" style="left:372px;top:250px">庚午北</div><div class="map-area" style="left:440px;top:510px">庚午中</div><div class="map-area" style="left:270px;top:610px">庚午南</div>' +
      pins + '<div class="map-north">北<i></i></div><div class="map-here"></div><div class="map-here-label">' + esc(DATA.hospital.replace('病院', '')) + '</div>' +
      '<div class="map-scale"><i></i>200m　歩いて3〜4分</div></div>' +
      '<div class="fit places-fit"><div class="fit-inner"><div class="places"><div class="places-col">' + list.slice(0, half).map(place).join('') + '</div>' +
      '<div class="places-col">' + list.slice(half).map(place).join('') + nopinHtml + '</div></div></div></div>' +
      '</div>' +
      foot('はじめて行くときの相談', '出典：' + DATA.center.name + sourceLine() + '、地図は国土地理院。「歩いて約○分」「車で約○分」は病院からの直線距離をもとにした目安です（歩きは分速60m、車は信号待ちを含めて時速18kmほど）。足の具合や道の混み方でもっとかかります。', 1) +
      '</section>';
  }

  // 並び順を保ったまま、いちばん高い列が低くなるように k 列に分ける
  function partition(items, k, weight) {
    var n = items.length, w = items.map(weight), pre = [0];
    w.forEach(function (x, i) { pre.push(pre[i] + x); });
    var INF = 1e9, best = [], cut = [];
    for (var j = 0; j <= k; j++) { best.push([]); cut.push([]); for (var i = 0; i <= n; i++) { best[j].push(INF); cut[j].push(0); } }
    best[0][0] = 0;
    for (j = 1; j <= k; j++) for (i = 0; i <= n; i++) for (var t = 0; t <= i; t++) {
      var v = Math.max(best[j - 1][t], pre[i] - pre[t]);
      if (v < best[j][i]) { best[j][i] = v; cut[j][i] = t; }
    }
    var out = [], end = n;
    for (j = k; j >= 1; j--) { var st = cut[j][end]; out.unshift(items.slice(st, end)); end = st; }
    return out;
  }

  // ---------- 2枚目 今月の集まり ----------
  function sheetMonth(date) {
    var y = date.getFullYear(), m = date.getMonth();
    var vis = visible();
    var dayCol = function (dow) {
      var ds = S.datesOfDow(y, m, dow);
      var probe = new Date(y, m, ds[0]);
      var items = vis.filter(function (g) { return S.hitsByKind(g, probe, 'weekly'); }).sort(S.byStart);
      return '<div class="wday"><div class="wday-h"><b>' + S.DOW[dow] + '</b><span>' + ds.join('・') + '日</span></div>' +
        items.map(function (g) {
          var v = venueOf(g);
          return '<div class="witem"><div class="witem-t"><b>' + esc(S.timeText(g)) + '</b>' + feeHtml(g) + '</div>' +
            '<div class="witem-n">' + (v && v.pin ? pinHtml(v.pin, 24) : '') + '<span>' + esc(g.name) + '</span></div></div>';
        }).join('') + '</div>';
    };
    var week = [1, 2, 3, 4, 5].map(dayCol).join('') + '<div class="wpair">' + dayCol(6) + dayCol(0) + '</div>';

    var days = [];
    for (var d = 1; d <= S.daysInMonth(y, m); d++) {
      var dt = new Date(y, m, d);
      var ev = vis.filter(function (g) { return S.hitsByKind(g, dt, 'nth'); }).sort(S.byStart);
      if (ev.length) days.push({ d: d, dow: dt.getDay(), ev: ev });
    }
    var cols = partition(days, 5, function (x) {
      return 0.6 + x.ev.reduce(function (a, g) {
        return a + Math.ceil((S.timeText(g).length + g.name.length + (g.fee || '').length + 3) / 17);
      }, 0);
    });
    var today = date.getDate();
    var special = cols.map(function (c) {
      return '<div class="special-col">' + c.map(function (x) {
        return '<div class="sday"><div class="sday-d"><b>' + x.d + '</b><span>' + S.DOW[x.dow] + '</span>' + (x.d === today ? '<em>今日</em>' : '') + '</div><div class="sday-ev">' +
          x.ev.map(function (g) {
            var v = venueOf(g);
            return '<div class="sev"><div class="sev-t"><b>' + esc(S.timeText(g)) + '</b>' + (v && v.pin ? pinHtml(v.pin, 22) : '') + feeHtml(g) + '</div><strong>' + esc(g.name) + '</strong></div>';
          }).join('') + '</div></div>';
      }).join('') + '</div>';
    }).join('');

    // 2枚目はカレンダーの形（?month=list で前の曜日別リストに戻せる）
    var CAL = Q.get('month') !== 'list';
    if (CAL) { week = weekBand(vis, y, m); special = calendar(days, y, m, today); }
    return '<section class="sheet" data-sheet="2"' + (CAL ? ' data-cal' : '') + '>' +
      head(2, '庚午北・庚午中・庚午南　' + y + '年', (m + 1) + '月の集まり', 'legend', date) +
      '<div class="fit"><div class="fit-inner">' +
      '<div class="sec"><h2 class="sec-h">毎週ある集まり<small>曜日ごとに、朝の早い順</small></h2><div class="week">' + week + '</div></div>' +
      '<div class="sec" style="margin-top:16px"><h2 class="sec-h">この日だけの集まり<small>月に1〜3回。日付の早い順</small></h2>' +
      (days.length ? '<div class="' + (CAL ? 'cal' : 'special') + '">' + special + '</div>' : '<div class="empty">この月はありません。</div>') + '</div>' +
      '</div></div>' +
      foot('祝日や年末年始に開くかどうかは', '日付は「第1火曜」などの決まりを' + y + '年' + (m + 1) + '月に当てはめたもの。祝日や年末年始の休みは元の資料に書かれていません。番号のない集まりは場所の記載なし。年に数回の集まりは省いています。' + (vis.some(function (g) { return g.venue_inferred; }) ? '※は場所が元の表からはっきりしないもの（要確認）。' : '') + '出典：' + DATA.center.name + sourceLine() + '。', 2) +
      '</section>';
  }

  // 毎週の集まりを、曜日ごとに1行で並べる（カレンダー案）
  function weekBand(vis, y, m) {
    // 下のカレンダーと同じ7列（月〜日）にそろえ、曜日ごとに上から朝の早い順に並べる
    return [1, 2, 3, 4, 5, 6, 0].map(function (dow) {
      var probe = new Date(y, m, S.datesOfDow(y, m, dow)[0]);
      var items = vis.filter(function (g) { return S.hitsByKind(g, probe, 'weekly'); }).sort(S.byStart);
      return '<div class="wcol' + (dow === 0 ? ' sun' : dow === 6 ? ' sat' : '') + '"><div class="wcol-h">毎週 ' + S.DOW[dow] + '曜</div>' +
        items.map(function (g) {
          var v = venueOf(g);
          return '<div class="wc"><div class="wc-t"><b>' + esc(S.timeText(g).replace(/〜.*/, '〜')) + '</b>' + (v && v.pin ? pinHtml(v.pin, 20) : '') + (S.isFree(g) ? '<span class="free">無料</span>' : '') + joinTag(g) + '</div><div class="wc-n">' + esc(g.name) + '</div></div>';
        }).join('') + '</div>';
    }).join('');
  }
  // この日だけの集まりを月のカレンダーに入れる（カレンダー案）
  function calendar(days, y, m, today) {
    var byDay = {}; days.forEach(function (x) { byDay[x.d] = x.ev; });
    var first = new Date(y, m, 1).getDay(), lead = (first + 6) % 7, n = S.daysInMonth(y, m);
    var cells = ['月', '火', '水', '木', '金', '土', '日'].map(function (w, i) { return '<div class="cal-h' + (i === 5 ? ' sat' : i === 6 ? ' sun' : '') + '">' + w + '</div>'; });
    for (var i = 0; i < lead; i++) cells.push('<div class="cal-c off"></div>');
    for (var d = 1; d <= n; d++) {
      var dow = new Date(y, m, d).getDay();
      cells.push('<div class="cal-c' + (d === today ? ' today' : '') + (dow === 0 ? ' sun' : dow === 6 ? ' sat' : '') + '"><div class="cal-d">' + d + (d === today ? '<em>今日</em>' : '') + '</div>' +
        (byDay[d] || []).map(function (g) {
          var v = venueOf(g);
          return '<div class="cev"><b>' + esc(S.timeText(g).replace(/〜.*/, '〜')) + '</b>' + (v && v.pin ? pinHtml(v.pin, 20) : '') + '<span>' + esc(g.name) + '</span>' + (S.isFree(g) ? '<span class="free">無料</span>' : '') + joinTag(g) + '</div>';
        }).join('') + '</div>');
    }
    // 月末の空いたマスを「みんなからのひとこと」の欄にする（2マス以上あるとき。なければ月初の空きマス）
    var trail = (7 - (lead + n) % 7) % 7;
    var memo = function (k) { return '<div class="cal-memo" style="grid-column:span ' + k + '"><b>みんなからのひとこと</b></div>'; };
    if (trail >= 2) cells.push(memo(trail));
    else {
      while ((cells.length - 7) % 7) cells.push('<div class="cal-c off"></div>');
      if (lead >= 2) cells.splice(7, lead, memo(lead));
    }
    return cells.join('');
  }

  // ---------- 3枚目 今日と明日 ----------
  function sheetToday(date) {
    var vis = visible();
    var on = function (d) { return vis.filter(function (g) { return S.occursOn(g, d); }).sort(S.byStart); };
    var d1 = addDays(date, 1), d2 = addDays(date, 2);
    var todayList = on(date);

    var n = todayList.length;
    var colsN = n <= 2 ? n || 1 : n <= 4 ? 2 : n <= 9 ? 3 : 4;
    var rows = Math.max(1, Math.ceil(n / colsN));
    var size = n <= 4 ? 'xl' : n <= 6 ? 'l' : 'm';

    var cards = todayList.map(function (g) {
      var v = venueOf(g);
      return '<div class="card"><div class="card-top"><span class="card-time">' + esc(S.timeText(g)) + '</span>' + feeHtml(g) + '</div>' +
        '<div class="card-name' + (g.name.length > 8 ? ' long' : '') + '">' + esc(g.name) + '</div>' + extraHtml(g, 'card') +
        '<div class="card-place">' + (v && v.pin ? pinHtml(v.pin, 32) : '') + '<div><div class="p">' + esc(placeName(g)) + '</div>' +
        (v && v.dist_m ? '<div class="a"><span>歩いて約' + walkMin(v.dist_m) + '分</span><span>車で約' + carMin(v.dist_m) + '分</span></div>' : '') + '</div></div>' +
        (g.desc ? '<div class="card-desc">' + esc(g.desc) + '</div>' : '') + '</div>';
    }).join('');

    function dayList(label, d) {
      var list = on(d);
      return '<div class="next-day"><h2 class="td-h">' + label + '<small>' + esc(jpDate(d)) + '</small></h2><div class="fit"><div class="fit-inner"><div class="next-list' + (list.length > 5 ? ' compact' : '') + '">' +
        (list.map(function (g) {
          var v = venueOf(g);
          return '<div class="next"><div class="next-t"><b>' + esc(S.timeText(g)) + '</b>' + feeHtml(g) + '</div>' +
            '<div class="next-n">' + esc(g.name) + '</div>' + extraHtml(g, 'next') +
            '<div class="next-p">' + (v && v.pin ? pinHtml(v.pin, 26) : '') + '<span>' + esc(placeName(g)) + '</span></div></div>';
        }).join('') || '<div class="empty">この日はありません。</div>') + '</div></div></div></div>';
    }

    return '<section class="sheet" data-sheet="3">' +
      head(3, jpDate(date) + 'から3日間', 'このあと、寄ってみませんか', 'legend', date) +
      '<div class="td-body">' +
      '<div class="td-today"><h2 class="td-h td-h-big"><span class="lab">今日</span><span class="dt">' + esc(longDate(date)) + '</span></h2>' +
      (n ? '<div class="fit"><div class="fit-inner" style="height:100%"><div class="cards size-' + size + '" style="grid-template-columns:repeat(' + colsN + ',minmax(0,1fr));grid-template-rows:repeat(' + rows + ',minmax(0,1fr))">' + cards + '</div></div></div>'
        : '<div class="empty big">今日は、おでかけマップに載っている集まりはありません。<br>明日とあさっての分をご覧ください。</div>') + '</div>' +
      dayList('明日', d1) + dayList('あさって', d2) +
      '</div>' +
      foot('はじめて行くときの相談', 'オレンジの番号は1枚目の地図の番号です。行く前に、センターに電話で確かめてください。出典：' + DATA.center.name + sourceLine() + '。', 3) +
      '</section>';
  }

  // ---------- はみ出し対策 ----------
  function fitAll() {
    document.querySelectorAll('.fit').forEach(function (box) {
      var inner = box.firstElementChild;
      inner.style.transform = ''; inner.style.width = '';
      var have = box.clientHeight;
      if (inner.scrollHeight <= have + 1) return;
      // 縮めると横幅が広がって折り返しが減るので、収まるいちばん大きい倍率を探す
      var lo = 0.5, hi = 1, i;
      for (i = 0; i < 8; i++) {
        var mid = (lo + hi) / 2;
        inner.style.width = (100 / mid) + '%';
        if (inner.scrollHeight * mid <= have) lo = mid; else hi = mid;
      }
      inner.style.width = (100 / lo) + '%';
      inner.style.transform = 'scale(' + lo + ')';
    });
  }

  // ---------- 画面での見え方 ----------
  function layoutPreview() {
    var wrap = document.getElementById('sheets');
    var avail = Math.min(wrap.clientWidth, 1587);
    var s = avail / 1587;
    document.querySelectorAll('.frame').forEach(function (f) {
      f.style.width = (1587 * s) + 'px'; f.style.height = (1122 * s) + 'px';
      f.firstElementChild.style.transform = 'scale(' + s + ')';
    });
  }

  function chosenSheets() {
    return [1, 2, 3].filter(function (n) { var c = document.getElementById('pick' + n); return !c || c.checked; });
  }

  function render() {
    var input = document.getElementById('date');
    var date = parseYmd(input.value) || new Date();
    var html = { 1: sheetMap, 2: sheetMonth, 3: sheetToday };
    var out = chosenSheets().map(function (n) { return '<div class="frame">' + html[n](date) + '</div>'; }).join('');
    document.getElementById('sheets').innerHTML = out || '<p class="none">印刷する紙を1枚以上選んでください。</p>';
    var imgs = Array.prototype.slice.call(document.querySelectorAll('#sheets img'));
    Promise.all(imgs.map(function (im) { return im.complete ? 0 : new Promise(function (r) { im.onload = im.onerror = r; }); }))
      .then(function () { return document.fonts ? document.fonts.ready : 0; })
      .then(function () { fitAll(); layoutPreview(); });
    fitAll(); layoutPreview();
    var t = new Date();
    document.getElementById('dateNote').textContent = ymd(date) === ymd(t) ? '（今日）' : '（今日ではない日付です）';
  }

  function loadData() {
    var api = window.ODEKAKE_API;
    return (api ? fetch(api + '/api/data', { cache: 'no-store' }) : Promise.reject()).then(function (r) {
      if (!r.ok) throw new Error('api ' + r.status);
      return r.json();
    }).catch(function () {
      return fetch('data/gatherings.json', { cache: 'no-store' }).then(function (r) { return r.json(); });
    });
  }

  function setupReport() {
    var dlg = document.getElementById('reportDlg');
    if (!dlg) return;
    document.getElementById('reportOpen').addEventListener('click', function () { dlg.showModal(); });
    document.getElementById('reportCancel').addEventListener('click', function () { dlg.close(); });
    document.getElementById('reportForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var text = document.getElementById('reportText').value.trim();
      var msg = document.getElementById('reportMsg');
      if (!text) { msg.textContent = '内容を書いてください。'; return; }
      if (!window.ODEKAKE_API) { msg.textContent = 'いまは送れません。支援センターか担当者に直接お知らせください。'; return; }
      msg.textContent = '送っています…';
      fetch(window.ODEKAKE_API + '/api/reports', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: text }) })
        .then(function (r) { if (!r.ok) throw new Error(); msg.textContent = '送りました。ありがとうございます。'; document.getElementById('reportText').value = ''; setTimeout(function () { dlg.close(); msg.textContent = ''; }, 1500); })
        .catch(function () { msg.textContent = '送れませんでした。時間をおいてもう一度お試しください。'; });
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    var input = document.getElementById('date');
    var q = new URLSearchParams(location.search).get('date');
    input.value = parseYmd(q) ? q : ymd(new Date());
    loadData().then(function (d) {
      DATA = d;
      render();
      var upd = document.getElementById('dataNote');
      if (upd && d.updated_at) upd.textContent = 'データ最終更新：' + d.updated_at.slice(0, 16).replace('T', ' ');
    }).catch(function () {
      document.getElementById('sheets').innerHTML = '<p class="none">データを読み込めませんでした。インターネットにつながっているか確かめてください。</p>';
    });
    input.addEventListener('change', render);
    document.getElementById('today').addEventListener('click', function () { input.value = ymd(new Date()); render(); });
    [1, 2, 3].forEach(function (n) { var c = document.getElementById('pick' + n); if (c) c.addEventListener('change', render); });
    document.getElementById('print').addEventListener('click', function () { fitAll(); window.print(); });
    window.addEventListener('resize', layoutPreview);
    window.addEventListener('beforeprint', fitAll);
    setupReport();
  });

  window.__render = render;
})();
