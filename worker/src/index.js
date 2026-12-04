// 保存の中継役（Cloudflare Workers）。
// 印刷ページ（GitHub Pages）からの保存を受け取り、GitHub のリポジトリにコミットする。
// GitHub の書き込み用トークンはここだけに置き、ブラウザには出さない。
//
// 環境変数（wrangler secret / vars）
//   GITHUB_TOKEN   リポジトリの Contents・Issues・Actions に書き込める fine-grained token（secret）
//   GITHUB_REPO    "owner/name"
//   GITHUB_BRANCH  既定 "main"
//   DATA_PATH      既定 "public/data/gatherings.json"
//   ALLOW_ORIGIN   印刷ページの URL（例 https://owner.github.io）
import { validate, ValidationError } from '../../lib/validate.js';

const BOT = { name: 'おでかけ地図の編集', email: 'odekake-bot@users.noreply.github.com' };
const REPORT_LABEL = '修正のお願い';
const MAX_BYTES = 400 * 1024;

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }

export default {
  async fetch(request, env) {
    const cors = {
      'Access-Control-Allow-Origin': env.ALLOW_ORIGIN || '*',
      'Access-Control-Allow-Methods': 'GET, PUT, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Vary': 'Origin',
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    try {
      const res = await route(request, env);
      return reply(res, 200, cors);
    } catch (e) {
      const status = e instanceof HttpError ? e.status : e instanceof ValidationError ? 400 : 500;
      const message = status === 500 ? 'サーバーでエラーが起きました' : e.message;
      return reply({ error: message }, status, cors);
    }
  },
};

function reply(body, status, cors) {
  return new Response(JSON.stringify(body), {
    status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

async function route(request, env) {
  const url = new URL(request.url);
  const p = url.pathname.replace(/\/+$/, '');
  const m = request.method;
  if (p === '/api/data' && m === 'GET') return getData(env);
  if (p === '/api/data' && m === 'PUT') return putData(env, await body(request));
  if (p === '/api/history' && m === 'GET') return url.searchParams.get('id') ? getVersion(env, url.searchParams.get('id')) : history(env);
  if (p === '/api/restore' && m === 'POST') return restore(env, await body(request));
  if (p === '/api/reports' && m === 'GET') return reports(env);
  if (p === '/api/reports' && m === 'POST') return report(env, await body(request));
  if (p === '/api/reports/done' && m === 'POST') return reportDone(env, await body(request));
  if (p === '/api/check-center' && m === 'POST') return checkCenter(env);
  throw new HttpError(404, 'ありません');
}

async function body(request) {
  const text = await request.text();
  if (text.length > MAX_BYTES) throw new HttpError(413, 'データが大きすぎます');
  try { return JSON.parse(text); } catch { throw new HttpError(400, 'JSON として読めません'); }
}

const clip = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
// スタッフの名前は公開リポジトリに残さない。イニシャル（英字2〜4文字）だけ残す。
const initials = (s) => (String(s || '').toUpperCase().match(/[A-Z]/g) || []).join('').slice(0, 4);

// ---------- GitHub ----------
async function gh(env, path, init = {}) {
  const res = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}${path}`, {
    ...init,
    headers: {
      'Authorization': `Bearer ${env.GITHUB_TOKEN}`,
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'odekake-relay',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });
  if (res.status === 409 || res.status === 422) throw new HttpError(409, 'ほかの人が先に保存しました。画面を読み込み直してから、もう一度直してください。');
  if (!res.ok) throw new Error(`GitHub ${res.status}`);
  return res.status === 204 ? null : res.json();
}
const branch = (env) => env.GITHUB_BRANCH || 'main';
const dataPath = (env) => env.DATA_PATH || 'public/data/gatherings.json';

function b64decode(b64) {
  const bin = atob(b64.replace(/\n/g, ''));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}
function b64encode(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

async function readFile(env, ref) {
  const f = await gh(env, `/contents/${dataPath(env)}?ref=${encodeURIComponent(ref || branch(env))}`);
  return { sha: f.sha, data: JSON.parse(b64decode(f.content)) };
}

async function writeFile(env, data, sha, message) {
  const at = new Date().toISOString();
  data.updated_at = at;
  delete data.version;
  const res = await gh(env, `/contents/${dataPath(env)}`, {
    method: 'PUT',
    body: JSON.stringify({
      message, sha, branch: branch(env), committer: BOT, author: BOT,
      content: b64encode(JSON.stringify(data, null, 1) + '\n'),
    }),
  });
  return { version: res.content.sha, updated_at: at };
}

// ---------- データ ----------
async function getData(env) {
  const { sha, data } = await readFile(env);
  data.version = sha; // 同時に保存したときの見分けに使う
  return data;
}

async function putData(env, b) {
  const who = initials(b.author);
  if (!who) throw new HttpError(400, '直した人のイニシャル（例 TA）を書いてください');
  validate(b.data);
  const cur = await readFile(env);
  if (b.base_version && b.base_version !== cur.sha) {
    throw new HttpError(409, 'ほかの人が先に保存しました。画面を読み込み直してから、もう一度直してください。');
  }
  const msg = `${clip(b.message, 120) || 'データを直しました'}（${who}）`;
  return { ok: true, ...(await writeFile(env, b.data, cur.sha, msg)) };
}

async function history(env) {
  const list = await gh(env, `/commits?path=${encodeURIComponent(dataPath(env))}&sha=${branch(env)}&per_page=100`);
  return list.map((c) => ({ id: c.sha, at: c.commit.committer.date, message: c.commit.message.split('\n')[0] }));
}

async function getVersion(env, id) {
  if (!/^[0-9a-f]{40}$/.test(id)) throw new HttpError(400, 'id が違います');
  return (await readFile(env, id)).data;
}

async function restore(env, b) {
  const who = initials(b.author);
  if (!who) throw new HttpError(400, '戻す人のイニシャル（例 TA）を書いてください');
  if (!/^[0-9a-f]{40}$/.test(b.id || '')) throw new HttpError(400, 'id が違います');
  const commit = await gh(env, `/commits/${b.id}`);
  const old = (await readFile(env, b.id)).data;
  const cur = await readFile(env);
  const jst = new Date(Date.parse(commit.commit.committer.date) + 9 * 3600 * 1000).toISOString();
  const at = `${Number(jst.slice(5, 7))}月${Number(jst.slice(8, 10))}日 ${jst.slice(11, 16)}`;
  return { ok: true, ...(await writeFile(env, old, cur.sha, `${at} の版に戻しました（${who}）`)) };
}

// ---------- 修正のお願い（GitHub の Issue として残す） ----------
async function reports(env) {
  const list = await gh(env, `/issues?labels=${encodeURIComponent(REPORT_LABEL)}&state=all&per_page=100`);
  return list.map((i) => ({ id: i.number, at: i.created_at, text: i.body || '', name: '', done: i.state === 'closed' }));
}

async function report(env, b) {
  const text = clip(b.text, 2000);
  if (!text) throw new HttpError(400, '内容を書いてください');
  const head = text.split(/[。\n]/)[0].slice(0, 40);
  await gh(env, '/issues', { method: 'POST', body: JSON.stringify({ title: `修正のお願い：${head}`, body: text, labels: [REPORT_LABEL] }) });
  return { ok: true };
}

async function reportDone(env, b) {
  const n = Number(b.id);
  if (!Number.isInteger(n) || n < 1) throw new HttpError(400, 'id が違います');
  await gh(env, `/issues/${n}`, { method: 'PATCH', body: JSON.stringify({ state: b.done ? 'closed' : 'open' }) });
  return { ok: true };
}

// ---------- センターの最新情報を確認（情報収集ワークフローを動かす） ----------
let lastCheck = 0;
async function checkCenter(env) {
  if (Date.now() - lastCheck < 10 * 60 * 1000) return { ok: true, note: '少し前に確認を始めています' };
  lastCheck = Date.now();
  await gh(env, '/actions/workflows/collect.yml/dispatches', { method: 'POST', body: JSON.stringify({ ref: branch(env) }) });
  return { ok: true };
}
