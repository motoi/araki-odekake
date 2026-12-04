import { json, handle, readBody, validate, current, save, seed, clip, HttpError } from '../../lib/store.js';

// いまのデータ
export const onRequestGet = handle(async ({ env, request }) => json(await current(env, request)));

// データを保存する（だれでも保存できる。変更の記録が残り、いつでも戻せる）
export const onRequestPut = handle(async ({ env, request }) => {
  const body = await readBody(request);
  const author = clip(body.author, 40);
  const message = clip(body.message, 200);
  if (!author) throw new HttpError(400, '直した人の名前を書いてください');
  const data = body.data;
  validate(data);
  const now = await env.STORE.get('data:current');
  const cur = now ? JSON.parse(now) : null;
  // 2人が同時に直したとき、あとの人が前の人の変更を消してしまわないようにする
  const curVersion = cur ? cur.version : 'seed';
  if (body.base_version && body.base_version !== curVersion) {
    throw new HttpError(409, 'ほかの人が先に保存しました。画面を読み込み直してから、もう一度直してください。');
  }
  if (!cur) {
    const first = await seed(env, request);
    await save(env, first, 'はじめのデータ', 'おでかけマップの表から作った最初のデータ', Date.now() - 1000);
  }
  const saved = await save(env, data, author, message || '（ひとことなし）');
  return json({ ok: true, version: saved.version, updated_at: saved.updated_at });
});
