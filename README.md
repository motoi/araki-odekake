# おでかけ地図 A3印刷（荒木脳神経外科病院）

広島市庚午地域包括支援センターの「おでかけマップ」をもとに、A3横の紙を3枚印刷するページです。

1. 地図と場所の一覧
2. 今月の集まり（毎週あるもの・この日だけのもの）
3. 今日と明日の集まり（職員が手書きでひとこと書ける欄つき）

「今月」と「今日・明日」は、ページを開いた日付からその場で組み立てます。毎日作り直す必要はありません。

## 使い方（病院のスタッフ向け）

- **印刷**：ページを開いて「A3で印刷する」を押し、プリンターを選んで印刷します。用紙はA3横・余白なしに決めてあります。
- **間違いに気づいたら**：「間違いを知らせる」から送ります（内容は公開されるので、個人の名前は書かない）。
- **直す**：「データを直す」から、だれでも直せます。アカウントは要りません。保存するたびに記録が残り、「変更の記録・元に戻す」からいつでも前の版に戻せます。記録には名前ではなくイニシャルだけが残ります。

## しくみ

```
病院のパソコン（Edge）
   │ 見る・印刷する
   ▼
GitHub Pages（public/ をそのまま公開）── データは public/data/gatherings.json
   │ 保存・元に戻す・修正のお願い
   ▼
保存の中継役（Cloudflare Workers、worker/）── GitHub の鍵はここだけに置く
   │ コミット／Issue
   ▼
このリポジトリ（変更の記録＝コミット、修正のお願い＝Issue）
```

| 場所 | 中身 |
|---|---|
| `public/` | 印刷ページ（`index.html`）と編集画面（`edit.html`）。`config.js` に中継役の URL を書く |
| `public/data/gatherings.json` | データ。`venues`（場所）と `gatherings`（集まり） |
| `worker/` | 保存の中継役。保存をコミットに、修正のお願いを Issue に変える |
| `lib/validate.js` | 保存してよい形かの確認（中継役で使う） |
| `.github/workflows/pages.yml` | `public/` が変わったら GitHub Pages に公開 |
| `scripts/build_seed.py` | 最初のデータを作った下ごしらえ（もう使わない） |

開催の決まりは `{"type":"weekly","dows":[1,3]}`（毎週 月・水）か `{"type":"nth","dow":2,"nth":[1,3]}`（第1・3 火曜）。曜日は 0=日〜6=土。

中継役がなくても（`config.js` が空でも）、見る・印刷するは動きます。

## 公開のしかた（最初の1回）

1. **GitHub Pages**：リポジトリの Settings → Pages → Source を「GitHub Actions」にする。`main` に push すると公開される。
2. **GitHub の鍵**：Settings → Developer settings → Fine-grained tokens で、このリポジトリだけに Contents（読み書き）・Issues（読み書き）・Actions（読み書き）を許したトークンを作る。
3. **中継役**：Cloudflare の無料アカウントで
   ```sh
   npm install
   npx wrangler login
   npx wrangler secret put GITHUB_TOKEN --config worker/wrangler.toml   # 2. のトークンを貼る
   npm run relay:deploy
   ```
   `worker/wrangler.toml` の `GITHUB_REPO` と `ALLOW_ORIGIN` は先に書き換える。
4. 表示された `https://araki-odekake.○○.workers.dev` を `public/config.js` に書いて push する。
5. Issue のラベル「修正のお願い」を作っておく。
6. 公開された `https://○○.github.io/araki-odekake/` を、病院のパソコンのデスクトップに Edge のショートカットとして置く。

## 手元で動かす

```sh
npm run dev      # http://localhost:8765 （見る・印刷するだけ）
npm test         # 開催日の計算と、中継役（偽の GitHub につないで）のテスト
```
