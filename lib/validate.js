export class ValidationError extends Error {}

// 保存してよい形かを確かめる（中継プログラムと編集画面で共通）
const TIME = /^$|^\d{1,2}:\d{2}$/;

// 保存してよい形かを確かめる。壊れたデータで印刷ページが止まらないようにするため。
export function validate(data) {
  const bad = (m) => { throw new ValidationError(m); };
  if (!data || typeof data !== 'object') bad('データがありません');
  if (data.schema !== 1) bad('データの版（schema）が違います');
  if (!Array.isArray(data.venues) || !Array.isArray(data.gatherings)) bad('場所と集まりの一覧が必要です');
  if (!data.center || typeof data.center.tel !== 'string') bad('支援センターの電話番号が必要です');
  const vids = new Set();
  for (const v of data.venues) {
    if (!v || typeof v.id !== 'string' || !v.id) bad('場所に id がありません');
    if (vids.has(v.id)) bad(`場所の id が重なっています：${v.id}`);
    vids.add(v.id);
    if (typeof v.name !== 'string' || !v.name.trim()) bad(`場所 ${v.id} の名前が空です`);
    for (const k of ['pin', 'x', 'y', 'dist_m']) {
      if (v[k] != null && !(typeof v[k] === 'number' && isFinite(v[k]))) bad(`場所「${v.name}」の ${k} は数字にしてください`);
    }
  }
  const gids = new Set();
  for (const g of data.gatherings) {
    if (!g || typeof g.id !== 'string' || !g.id) bad('集まりに id がありません');
    if (gids.has(g.id)) bad(`集まりの id が重なっています：${g.id}`);
    gids.add(g.id);
    if (typeof g.name !== 'string' || !g.name.trim()) bad(`集まり ${g.id} の名前が空です`);
    if (g.venue_id != null && !vids.has(g.venue_id)) bad(`集まり「${g.name}」の場所が一覧にありません`);
    if (!TIME.test(g.start || '') || !TIME.test(g.end || '')) bad(`集まり「${g.name}」の時間は 9:30 のように書いてください`);
    if (!Array.isArray(g.rules)) bad(`集まり「${g.name}」の開催の決まりがありません`);
    for (const r of g.rules) {
      const days = (a) => Array.isArray(a) && a.every((d) => Number.isInteger(d) && d >= 0 && d <= 6);
      if (r.type === 'weekly') { if (!days(r.dows) || !r.dows.length) bad(`集まり「${g.name}」の曜日を選んでください`); }
      else if (r.type === 'nth') {
        if (!Number.isInteger(r.dow) || r.dow < 0 || r.dow > 6) bad(`集まり「${g.name}」の曜日を選んでください`);
        if (!Array.isArray(r.nth) || !r.nth.length || !r.nth.every((n) => Number.isInteger(n) && n >= 1 && n <= 5)) bad(`集まり「${g.name}」の「第何」を選んでください`);
      } else bad(`集まり「${g.name}」の開催の決まりの種類が違います`);
    }
    if (g.months_off && !(Array.isArray(g.months_off) && g.months_off.every((m) => Number.isInteger(m) && m >= 1 && m <= 12))) bad(`集まり「${g.name}」の休む月が違います`);
  }
  return true;
}

