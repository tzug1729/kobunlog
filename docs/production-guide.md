# 本番環境を自分で作る

更新：2026-12-25。実際のGitHub公開・Supabase作成・SQL実行・Vercelデプロイは利用者が行う。この文書を更新しただけでは公開されない。

## 1. 今の構成

依存なしのNode.js ES Modules、HTML、CSSを使う。Next.js/TypeScriptへは未移行。npmを使い、外部依存のインストールは不要。Vercelは静的なアプリ本体、PWAの公開ファイルと許可されたPNGを配信し、`api/index.mjs` が認証・保存・判定・公開・反応を処理する。

| Vercel設定 | 値 |
| --- | --- |
| Framework Preset | Other |
| Root Directory | リポジトリのルート |
| Build Command | npm run build |
| Output Directory | dist |
| Node.js | 26.x |

`vercel.json` と `package.json` に設定済み。Functionsの入口とrewritesを削除しない。`dist`だけをGitHub Pagesへ置く方法では、認証・保存・判定・反応は動かない。公開形式は [VercelのNode.js関数](https://vercel.com/docs/functions/runtimes/node-js) に沿う。

## 2. 本番用Supabase

開発用とは別のSupabaseプロジェクトを作ると、練習データと公開データを分けられる。作ったプロジェクトのSQL Editorで、次の順にファイル全体を実行する。既存環境では未適用のものだけを実行し、最初のSQLから繰り返さない。

1. supabase/migrations/20261114_private_drafts.sql
2. supabase/migrations/20261115_profiles.sql
3. supabase/migrations/20261117_publication_usage.sql
4. supabase/migrations/20261117_account_settings.sql
5. supabase/migrations/20261117_japanese_display_names.sql
6. supabase/migrations/20261117_retire_assistant.sql
7. supabase/migrations/20261117_strict_publication.sql
8. supabase/migrations/20261117_reactions.sql
9. supabase/migrations/20261118_reading_metadata.sql
10. supabase/migrations/20261119_article_management.sql
11. supabase/migrations/20261120_delete_confirmation.sql
12. supabase/migrations/20261225_author_posts.sql
13. supabase/migrations/20261225_private_categories.sql

最後のSQLで書き始めた日の記録、反応の一括集計、歌だけの記事の明示的な判定免除を追加する。既存記事・下書きは削除しない。過去の下書きで開始日が不明なものは「記録なし」と表示する。

AuthenticationでEmail認証とメール確認を有効にする。登録名は日本語・重複可、メールは重複不可。メール本文の有料編集は必須ではない。ただし、標準の送信サーバーは送信先がプロジェクトのチーム関係者に制限されており、誰でも登録できる本番のメール送信には独自SMTPを設定する。[Supabase公式のSMTP説明](https://supabase.com/docs/guides/auth/auth-smtp)

メール送信サービスで自分の送信元アドレス・ドメインを用意し、発行されたSMTPのHost・Port・Username・PasswordをSupabaseのAuthentication → SMTP Settingsへ設定する。送信元名・送信元アドレスも同じサービスで許可されたものを使う。SMTPの資格情報はSupabase側へ設定し、ブログの公開ファイルやNEXT_PUBLIC_へ入れない。チーム外の自分の別アドレスで、登録確認と合ひことば変更が届くことを公開前に確認する。送信サービスの選定・契約・DNS設定・実送信は今回未実施。

## 3. 手元の検査とGitHub

```sh
npm test
npm run check
npm run build
npm run verify-public
```

型検査・リンター・フォーマッターは未導入。`check`はJS構文検査。失敗したまま公開へ進まない。

まだGit管理していない場合だけ、リポジトリ内で次を実行する。

```sh
git init -b main
git add .gitignore .vercelignore .env.example AGENT.md AGENTS.md README.md package.json package-lock.json vercel.json api prototypes server scripts evaluation tests docs supabase
git status --short
git check-ignore .env.local tmp dist .vercel
git commit -m "Prepare Kobunlog production"
git remote add origin https://github.com/YOUR_NAME/kobunlog.git
git push -u origin main
```

先にGitHubで空のリポジトリを作り、YOUR_NAMEを自分の名前へ置き換える。既存のGit設定・remoteがあれば再作成せず確認する。`.env.local`・`tmp`・`dist`・`.vercel`を追加しない。Gitの名前とメールが未設定なら、このリポジトリに自分の値を設定する。秘密キーをコミット本文・画像・チャットへ貼らない。

## 4. Vercelへ登録する環境変数

VercelでGitHubのリポジトリをImportし、設定画面のEnvironment Variablesへ次を登録する。本番には **Production** を選ぶ。Previewを作る場合は、その環境にも対応する開発用の値を別途設定する。

| 名前 | 入れる値 |
| --- | --- |
| NEXT_PUBLIC_SUPABASE_URL | 本番用SupabaseのProject URL |
| NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY | 同じプロジェクトのpublishable key |
| SUPABASE_SERVICE_ROLE_KEY | 同じプロジェクトのサーバー専用service_role key |
| TYPESAFE_API_KEY | Jevのサーバー専用キー |
| KOBUNLOG_ADMIN_USER_IDS | 本番側の管理者UUID。最初は未設定でもよい |

NameとValueを別々に入力し、Valueへ `名前=` は入れない。`.env.local`をGitHubへ上げる必要はない。service_role・Jevキー・管理者UUID名簿にNEXT_PUBLIC_を付けない。管理者名簿が空でもアプリは動き、全員に通常の利用枠を適用する。

新しいSupabaseでは管理者のUUIDも変わる。最初に本番で本人の登録・メール確認を済ませ、Authentication → Usersのその人のUIDを確認してKOBUNLOG_ADMIN_USER_IDSへ設定する。開発用UUIDをそのまま流用しない。本人確認済みUUIDだけを設定し、メールや名前を名簿の代わりにしない。

環境変数の変更は、新しいデプロイで反映する。変更後はDeploymentsからRedeployする。[公式の環境変数の説明](https://vercel.com/docs/environment-variables)

## 5. 最初のDeploy

設定を確認して、自分でDeployを押す。**新しいVercelプロジェクトの最初のデプロイはProductionになる。CLIで `--prod` を省いても初回はPreviewにはならない。** 以前の手引きの「CLIなら初回からPreviewを作れる」という説明は訂正する。[公式の初回デプロイの説明](https://vercel.com/docs/deployments/environments#first-deployment)

出力された本番URLを控える。以後、Production Branch（通常main）への反映は本番に影響する。Previewとの使い分けは [ステージング手引き](staging-guide.md) を参照する。

## 6. Supabaseの戻り先

本番URLが `https://自分のホスト.vercel.app` なら、SupabaseのAuthentication → URL ConfigurationでSite URLをそのトップページに設定する。Redirect URLsには、本アプリの合ひことば変更が返る `https://自分のホスト.vercel.app/?recovery=1` を登録する。最終的に独自ドメインを使う場合は、実際に使うそのドメインに合わせる。開発のlocalhostは本番の戻り先と混同しない。[公式のRedirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)

登録確認の便りを開いた後は、メールと合ひことばで入る。合ひことば変更の便りは、送信したのと同じブラウザー・同じホストへ戻るPKCE方式。Previewで始めた手続きをProductionのURLへ移して続けない。標準メール本文のままで動作確認する。

## 7. 公開前の受入

1. 未ログインの「新しく書く」が入り口へ案内し、記事を作らない。
2. 登録・確認便り・ログイン・ログアウトを確認する。
3. 新しい白紙を作り、保存・再読込して文章と開始日・更新日が残ることを確認する。
4. 通常文は全体・全部分が合格した場合だけ投稿でき、指摘・保留・障害は公開されないことを確認する。
5. `//歌//` は判定から除外され、歌だけならJevを呼ばず投稿できることを確認する。Jevの判定結果を捏造する方式ではない。
6. 公開記事の初回投稿日が再投稿で変わらず、内容変更時に最終更新日が変わることを確認する。
7. 反応の追加・取り消し、一覧の合計、閲覧中の右の上位三種、下書きに得た件数を確認する。
8. 別の利用者の下書き・認証情報が出ず、未ログインの人も公開記事を読めることを確認する。
9. PC・狭い画面・200%拡大・日本語IME・キーボード・長文の横スクロールを確認する。ローカルの模擬試験だけで実機の確認済みとはしない。

Jevの通常枠は一人一日五回、全体一月百五十回。管理者のアプリ側回数制限だけを除外し、外部サービスの残高や制限は別。歌だけの記事はJevの枠を使わない。PNGは [画像の配置説明](design/reactions.md) に従う。

## 8. 失敗したとき

Build失敗はBuild Logs、API失敗はFunctionsのログを確認する。ログやスクリーンショットにCookie・キー・本文の機密情報を含めない。APIが404ならapi/とrewritesが送られているか、保存・反応が503なら同じSupabaseの鍵とSQLの適用順を確認する。環境変数を直しただけで反映されないときはRedeployする。

戻すときはDeploymentsから動作確認済みのデプロイを選ぶ。古いアプリへ戻してもDBのSQLや利用者データまで自動で戻るわけではない。今回のSQLは既存文章を消さず列・関数を追加更新する構成。
