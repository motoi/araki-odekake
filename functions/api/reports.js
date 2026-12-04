import { json, handle, readBody, revKey, clip, HttpError } from '../../lib/store.js';

// 修正のお願いの一覧（新しい順）
export const onRequestGet = handle(async ({ env }) => {
  const list = await env.STORE.list({ prefix: 'rep:', limit: 200 });
  const out = [];
  for (const k of list.keys) {
    out.push({ id: k.name.slice(4), text: await env.STORE.get(k.name), ...(k.metadata || {}) });
  }
  return json(out);
});

// 修正のお願いを受け付ける
export const onRequestPost = handle(async ({ env, request }) => {
  const body = await readBody(request);
  const text = clip(body.text, 2000);
  if (!text) throw new HttpError(400, '内容を書いてください');
  const at = new Date().toISOString();
  await env.STORE.put(revKey('rep:'), text, { metadata: { at, name: clip(body.name, 40), done: false } });
  return json({ ok: true });
});
