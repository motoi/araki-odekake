// Cloudflare KV（バインディング名 STORE）に、データ・変更の記録・修正のお願いを置く。
//   data:current         いまのデータ（JSON）
//   hist:<逆順の時刻>     変更の記録（値＝その時点のデータ全体、メタ＝日時・名前・ひとこと）
//   rep:<逆順の時刻>      修正のお願い（値＝本文、メタ＝日時・名前・対応済み）
// 逆順の時刻にすると、KV の一覧が新しい順に並ぶ。

export const MAX_BYTES = 400 * 1024;

export function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

export function revKey(prefix, now = Date.now()) {
  const rev = String(9999999999999 - now).padStart(13, '0');
  const rnd = Math.random().toString(36).slice(2, 6);
  return `${prefix}${rev}-${rnd}`;
}

export function clip(s, n) {
  return String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
}

export async function readBody(request) {
  const len = Number(request.headers.get('Content-Length') || 0);
  if (len > MAX_BYTES) throw new HttpError(413, 'データが大きすぎます');
  const text = await request.text();
  if (text.length > MAX_BYTES) throw new HttpError(413, 'データが大きすぎます');
  try { return JSON.parse(text); } catch { throw new HttpError(400, 'JSON として読めません'); }
}

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function handle(fn) {
  return async (ctx) => {
    try {
      if (!ctx.env.STORE) throw new HttpError(500, '保存場所（KV の STORE）が設定されていません');
      return await fn(ctx);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      return json({ error: 'サーバーでエラーが起きました' }, 500);
    }
  };
}

const TIME = /^$|^\d{1,2}:\d{2}$/;

// 保存してよい形かを確かめる。壊れたデータで印刷ページが止まらないようにするため。
export function validate(data) {
  const bad = (m) => { throw new HttpError(400, m); };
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

export async function seed(env, request) {
  // まだ一度も保存していないときは、公開ファイルの最初のデータを使う
  const url = new URL('/data/gatherings.json', request.url);
  const res = env.ASSETS ? await env.ASSETS.fetch(url) : await fetch(url);
  if (!res.ok) throw new HttpError(500, '最初のデータを読めません');
  const data = await res.json();
  data.version = data.version || 'seed';
  return data;
}

export async function current(env, request) {
  const text = await env.STORE.get('data:current');
  return text ? JSON.parse(text) : seed(env, request);
}

export async function save(env, data, author, message, now = Date.now()) {
  const at = new Date(now).toISOString();
  const key = revKey('hist:', now);
  data.version = key.slice(5);
  data.updated_at = at;
  data.updated_by = author;
  const text = JSON.stringify(data);
  await env.STORE.put(key, text, { metadata: { at, author, message } });
  await env.STORE.put('data:current', text);
  return data;
}
