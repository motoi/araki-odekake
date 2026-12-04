// 開催の決まり（毎週・第N曜日）から、日付ごとの集まりを割り出す。
// 印刷ページと編集画面の両方で使う。
(function (root) {
  'use strict';

  var DOW = ['日', '月', '火', '水', '木', '金', '土'];
  var WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

  function nthOf(date) { return Math.ceil(date.getDate() / 7); }

  function minutes(t) {
    var m = /^(\d{1,2}):(\d{2})$/.exec((t || '').trim());
    return m ? (+m[1]) * 60 + (+m[2]) : 24 * 60;
  }

  function byStart(a, b) {
    return minutes(a.start) - minutes(b.start) || (a.name < b.name ? -1 : 1);
  }

  function offThisMonth(g, date) {
    return (g.months_off || []).indexOf(date.getMonth() + 1) >= 0;
  }

  function ruleHits(rule, date) {
    var d = date.getDay();
    if (rule.type === 'weekly') return (rule.dows || []).indexOf(d) >= 0;
    if (rule.type === 'nth') return rule.dow === d && (rule.nth || []).indexOf(nthOf(date)) >= 0;
    return false;
  }

  function occursOn(g, date) {
    if (g.hidden || offThisMonth(g, date)) return false;
    return (g.rules || []).some(function (r) { return ruleHits(r, date); });
  }

  function hitsByKind(g, date, kind) {
    if (g.hidden || offThisMonth(g, date)) return false;
    return (g.rules || []).some(function (r) { return r.type === kind && ruleHits(r, date); });
  }

  function daysInMonth(y, m) { return new Date(y, m + 1, 0).getDate(); }

  function datesOfDow(y, m, dow) {
    var out = [];
    for (var d = 1; d <= daysInMonth(y, m); d++) if (new Date(y, m, d).getDay() === dow) out.push(d);
    return out;
  }

  function ruleLabel(rule) {
    if (rule.type === 'weekly') {
      var ds = WEEK_ORDER.filter(function (d) { return (rule.dows || []).indexOf(d) >= 0; });
      if (ds.length === 7) return '毎日';
      return '毎週 ' + ds.map(function (d) { return DOW[d]; }).join('・') + '曜';
    }
    if (rule.type === 'nth') {
      return '第' + (rule.nth || []).slice().sort().join('・') + ' ' + DOW[rule.dow] + '曜';
    }
    return '';
  }

  function shortRuleLabel(rule) {
    if (rule.type === 'weekly') {
      return WEEK_ORDER.filter(function (d) { return (rule.dows || []).indexOf(d) >= 0; })
        .map(function (d) { return DOW[d]; }).join('');
    }
    if (rule.type === 'nth') return '第' + (rule.nth || []).slice().sort().join('・') + DOW[rule.dow];
    return '';
  }

  function rulesLabel(g, short) {
    var rs = g.rules || [];
    if (!rs.length) return short ? '' : '不定期';
    return rs.map(short ? shortRuleLabel : ruleLabel).join(short ? '・' : '、');
  }

  function timeText(g) {
    if (!g.start) return '時間は都度';
    return g.start + '〜' + (g.end || '');
  }

  function isFree(g) { return (g.fee || '').trim() === '無料'; }

  root.Schedule = {
    DOW: DOW, WEEK_ORDER: WEEK_ORDER, nthOf: nthOf, minutes: minutes, byStart: byStart,
    occursOn: occursOn, hitsByKind: hitsByKind, daysInMonth: daysInMonth, datesOfDow: datesOfDow,
    ruleLabel: ruleLabel, rulesLabel: rulesLabel, timeText: timeText, isFree: isFree,
  };
})(typeof window !== 'undefined' ? window : globalThis);
