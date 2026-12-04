import { json, handle, readBody, save, clip, HttpError } from '../../lib/store.js';

// 前の版に戻す。戻したこと自体も新しい記録として残る。
export const onRequestPost = handle(async ({ env, request }) => {
  const body = await readBody(request);
  const id = String(body.id || '');
  const author = clip(body.author, 40);
  if (!author) throw new HttpError(400, '戻す人の名前を書いてください');
  if (!/^[0-9]{13}-[a-z0-9]{1,8}$/.test(id)) throw new HttpError(400, 'id が違います');
  const text = await env.STORE.get('hist:' + id);
  if (!text) throw new HttpError(404, 'その版は見つかりません');
  const old = JSON.parse(text);
  const at = old.updated_at ? old.updated_at.slice(0, 16).replace('T', ' ') : id;
  const saved = await save(env, old, author, `${at} の版に戻しました`);
  return json({ ok: true, version: saved.version });
});
