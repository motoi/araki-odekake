import { json, handle, readBody, HttpError } from '../../../lib/store.js';

// 修正のお願いを「対応した」にする
export const onRequestPost = handle(async ({ env, request }) => {
  const body = await readBody(request);
  const id = String(body.id || '');
  if (!/^[0-9]{13}-[a-z0-9]{1,8}$/.test(id)) throw new HttpError(400, 'id が違います');
  const got = await env.STORE.getWithMetadata('rep:' + id);
  if (got.value == null) throw new HttpError(404, '見つかりません');
  await env.STORE.put('rep:' + id, got.value, { metadata: { ...(got.metadata || {}), done: !!body.done } });
  return json({ ok: true });
});
