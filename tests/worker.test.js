// 中継役を、GitHub のふりをする偽物につないで確かめる
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../worker/src/index.js';

const seed = readFileSync(new URL('../public/data/gatherings.json', import.meta.url), 'utf8');
const env = { GITHUB_TOKEN: 't', GITHUB_REPO: 'o/r', ALLOW_ORIGIN: 'https://o.github.io' };

function fakeGitHub() {
  const commits = [];   // 新しい順 { sha, content, message, date, author }
  const issues = [];
  let n = 0;
  const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
  commits.push({ sha: 'a'.repeat(40), content: seed, message: '最初', date: '2026-12-01T00:00:00Z' });
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url); const p = u.pathname.replace('/repos/o/r', ''); const m = init.method || 'GET';
    const ok = (o, s = 200) => new Response(JSON.stringify(o), { status: s });
    if (p.startsWith('/contents/') && m === 'GET') {
      const ref = u.searchParams.get('ref');
      const c = ref === 'main' ? commits[0] : commits.find((x) => x.sha === ref);
      return c ? ok({ sha: 'blob-' + c.sha, content: b64(c.content) }) : ok({}, 404);
    }
    if (p.startsWith('/contents/') && m === 'PUT') {
      const b = JSON.parse(init.body);
      if (b.sha !== 'blob-' + commits[0].sha) return ok({ message: 'conflict' }, 409);
      const sha = String(++n).padStart(40, '0');
      commits.unshift({ sha, content: Buffer.from(b.content, 'base64').toString('utf8'), message: b.message, date: new Date().toISOString(), author: b.author });
      return ok({ content: { sha: 'blob-' + sha } }, 200);
    }
    if (p === '/commits') return ok(commits.map((c) => ({ sha: c.sha, commit: { message: c.message, committer: { date: c.date } } })));
    if (p.startsWith('/commits/')) { const c = commits.find((x) => x.sha === p.slice(9)); return ok({ commit: { committer: { date: c.date } } }); }
    if (p === '/issues' && m === 'POST') { const b = JSON.parse(init.body); issues.push({ number: issues.length + 1, ...b, state: 'open', created_at: 'now' }); return ok({}, 201); }
    if (p === '/issues') return ok(issues);
    if (p.startsWith('/issues/')) { issues[Number(p.slice(8)) - 1].state = JSON.parse(init.body).state; return ok({}); }
    return ok({}, 404);
  };
  return { commits, issues };
}

const call = async (method, path, body) => {
  const res = await worker.fetch(new Request('https://w.dev' + path, { method, body: body ? JSON.stringify(body) : undefined }), env);
  return { status: res.status, body: await res.json(), cors: res.headers.get('Access-Control-Allow-Origin') };
};

test('保存・同時保存の防止・履歴・元に戻す', async () => {
  const gh = fakeGitHub();
  const d = (await call('GET', '/api/data')).body;
  assert.equal(d.version, 'blob-' + 'a'.repeat(40));
  d.gatherings.find((g) => g.id === 'kougo-02').start = '10:30';
  const r1 = await call('PUT', '/api/data', { data: d, author: 'ta', message: '時間', base_version: d.version });
  assert.equal(r1.status, 200);
  assert.equal(r1.cors, 'https://o.github.io');
  assert.equal(gh.commits[0].message, '時間（TA）');
  assert.equal(gh.commits[0].author.name, 'おでかけ地図の編集');
  const r2 = await call('PUT', '/api/data', { data: d, author: 'ta', message: '古い版から', base_version: d.version });
  assert.equal(r2.status, 409);
  const h = (await call('GET', '/api/history')).body;
  assert.equal(h.length, 2);
  const r3 = await call('POST', '/api/restore', { id: h[1].id, author: 'KS' });
  assert.equal(r3.status, 200);
  const now = (await call('GET', '/api/data')).body;
  assert.equal(now.gatherings.find((g) => g.id === 'kougo-02').start, '10:00');
  assert.match(gh.commits[0].message, /の版に戻しました（KS）$/);
});

test('名前はコミットに残さず、イニシャルがないと保存できない', async () => {
  fakeGitHub();
  const d = (await call('GET', '/api/data')).body;
  assert.equal((await call('PUT', '/api/data', { data: d, author: '山田', base_version: d.version })).status, 400);
});

test('壊れたデータは保存しない', async () => {
  fakeGitHub();
  const d = (await call('GET', '/api/data')).body;
  d.gatherings[0].start = '朝';
  const r = await call('PUT', '/api/data', { data: d, author: 'TA', base_version: d.version });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /9:30/);
});

test('修正のお願いは Issue になり、対応済みにできる', async () => {
  const gh = fakeGitHub();
  assert.equal((await call('POST', '/api/reports', { text: '庚午カフェの時間が違います。' })).status, 200);
  assert.equal(gh.issues[0].labels[0], '修正のお願い');
  await call('POST', '/api/reports/done', { id: 1, done: true });
  assert.equal((await call('GET', '/api/reports')).body[0].done, true);
});
