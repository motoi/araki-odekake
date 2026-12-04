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
| `collector/` | 包括センターのサイトを見に行き、PDF の更新と「補足候補」を見つける（詳しくは `collector/README.md`） |
| `data/collector/` | 収集の記録（`manifest.json`）、補足候補（`candidates.json`）、おでかけマップの文字（`text-map/`）。PDF 本体は入れない |
| `.github/workflows/collect.yml` | 情報収集。「今すぐ確認」（中継役の `/api/check-center`）と毎週月曜 6:15 に動き、変化があれば Issue で知らせる |
| `scripts/build_seed.py` | 最初のデータを作った下ごしらえ（もう使わない） |

開催の決まりは `{"type":"weekly","dows":[1,3]}`（毎週 月・水）か `{"type":"nth","dow":2,"nth":[1,3]}`（第1・3 火曜）。曜日は 0=日〜6=土。

中継役がなくても（`config.js` が空でも）、見る・印刷するは動きます。

## 公開のしかた（最初の1回）

1. **GitHub Pages**：Settings → Pages → Build and deployment の Source を「GitHub Actions」にする。`main` に push すると `https://motoi.github.io/araki-odekake/` に公開される。
2. **GitHub の鍵**：Settings（アカウント）→ Developer settings → Fine-grained tokens で、このリポジトリだけに Contents・Issues・Actions の読み書きを許したトークンを作る。
3. **Cloudflare**：無料アカウントを作り、My Profile → API Tokens で「Edit Cloudflare Workers」テンプレートのトークンを作る。アカウント ID は Workers & Pages の画面の右側に出ている。
4. このリポジトリの Settings → Secrets and variables → Actions に `CLOUDFLARE_API_TOKEN`・`CLOUDFLARE_ACCOUNT_ID`・`RELAY_GITHUB_TOKEN`（2. のトークン）を入れ、Actions の「保存の中継役を公開する」を実行する。
5. 出てきた `https://araki-odekake.○○.workers.dev` を `public/config.js` に書く。
6. 公開された印刷ページを、病院のパソコンのデスクトップに Edge のショートカットとして置く。

## 手元で動かす

```sh
npm run dev      # http://localhost:8765 （見る・印刷するだけ）
npm test         # 開催日の計算と、中継役（偽の GitHub につないで）のテスト
```
