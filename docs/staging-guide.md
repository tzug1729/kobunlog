# ステージングとPreviewを自分で作る

更新：2026-11-18。最新の本番作成は [本番手引き](production-guide.md)。ここでは開発用Supabaseを使う確認環境を説明する。実際の操作・公開は利用者が行う。

## 構成と検査

Node.js 26.x・npm、Framework PresetはNext.js、Build Commandはnpm run build、Output Directoryは.next。

```sh
npm test
npm run check
npm run lint
npm run typecheck
npm run build
npm run verify-public
```

`.env.local`を共有せず、Vercelの環境変数へ登録する。必要な5種類とSQLの適用の順序は [本番手引き](production-guide.md) の2節・4節に記載した。確認環境には開発用Supabaseの値を使う。既存環境では未適用のSQLだけを実行する。

## 初回デプロイについての訂正

新規Vercelプロジェクトの最初のデプロイはProductionであり、CLIでも避けられない。以前の「初回からCLIでPreview」という説明は誤りだった。[公式仕様](https://vercel.com/docs/deployments/environments#first-deployment)

本番のデータと分離して練習する場合は、確認用Vercelプロジェクトを別に作り、初回のProduction環境にも開発用Supabaseの値を設定する。このProductionというラベルは、実際の本番用Supabaseを使うことを意味しない。本番用プロジェクトへの接続は [本番手引き](production-guide.md) に従って別途行う。

## 二回目以降のPreview

既存プロジェクトへCLIを結び付けるなら次を実行する。既に.vercelで結んでいる場合は、その接続先を確認する。

```sh
npx vercel login
npx vercel link
```

CLIの導入・ログインは自分で行う。`.vercel`はGit除外済み。Settings → Environment VariablesでPreview用の5種類を設定し、既存プロジェクトに次でデプロイする。

```sh
npx vercel
```

初回を終えたプロジェクトでは、通常この操作はPreviewになる。GitHub連携ではProduction Branch以外のブランチ（例：staging）を使う。変数変更後は新しくデプロイする。[環境の説明](https://vercel.com/docs/deployments/environments)

## 認証の戻り先

Previewの正確なホストが決まったら、開発用SupabaseのRedirect URLsへ `https://実際のホスト/?recovery=1` を追加する。Site URLはその確認環境のトップページとする。再デプロイでホストが変わる場合は、同じホストで確認便りを送り直してから試す。全Vercel利用者を許可するワイルドカードは使わない。本番の認証設定と混ぜない。

## 確認する動作

[本番手引き](production-guide.md) の受入項目を開発データで確認する。とくに所有者を分けた下書き、歌の除外・歌だけの投稿、反応の追加と取り消し、日付と得た件数を確認する。通常利用者と管理者の回数枠も確認する。実際に公開してよい試験文章を使い、他人の下書きや秘密を外部判定へ送らない。

## GitHubへ初めて置く場合

Gitの初期化・共有対象・pushの手順は [本番手引き](production-guide.md) の3節。すでにGit管理しているならinit・remote addを繰り返さない。ステージング用ブランチは次のように作る。

```sh
git switch -c staging
git push -u origin staging
```

本番用Supabaseへ変わる場合は、管理者のUUIDもその環境で確認し直してKOBUNLOG_ADMIN_USER_IDSへ設定する。実値をソースへ入れない。
