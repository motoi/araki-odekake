import { json, handle, HttpError } from '../../lib/store.js';

// 変更の記録の一覧（新しい順）。?id= を付けると、その版のデータを返す。
export const onRequestGet = handle(async ({ env, request }) => {
  const id = new URL(request.url).searchParams.get('id');
  if (id) {
    if (!/^[0-9]{13}-[a-z0-9]{1,8}$/.test(id)) throw new HttpError(400, 'id が違います');
    const text = await env.STORE.get('hist:' + id);
    if (!text) throw new HttpError(404, 'その版は見つかりません');
    return json(JSON.parse(text));
  }
  const list = await env.STORE.list({ prefix: 'hist:', limit: 200 });
  return json(list.keys.map((k) => ({ id: k.name.slice(5), ...(k.metadata || {}) })));
});
