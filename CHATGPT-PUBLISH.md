# Chat Publish Workflow

このリポジトリは、ChatGPT から HTML を公開するための共有先です。

作業開始前に、リポジトリ直下の [AGENTS.md](./AGENTS.md) を読んでください。GitHub連携から直接編集する場合も同じです。

## Trigger

ユーザーが以下のような意図を示したら、このワークフローを使います。

- 「公開して」
- 「これ共有して」
- 「HTMLにして公開」
- 「shareに上げて」
- 「html-shareに出して」

## Repository

- Repository: `g-kari/html-share`
- Branch: `main`
- Public directory: `public/`
- Base URL: `https://share.0g0.xyz`

## 記事を作る・直すときの共通プロンプト

以下を新規記事・既存記事の本文更新に使う。判断基準は [AGENTS.md](./AGENTS.md)。公開ツールに直接更新の手順があっても、`main` に直接書かず、通常PRで進める。

> **対象と判断**：対象URL、編集原本、更新する節、変えない範囲を先に特定する。冒頭で「何が変わったか／自分に関係するか／最初に何を見るか」に答える。身近な例を一つ入れ、初見でも用語が分かるように書く。既存記事は依頼外の節・デザイン・見出しID・公開URLを変えない。
>
> **事実と実務**：主要な主張には対応する一次資料を近くに置く。公式発表・提供開始・実測、推定・未確認を区別する。環境によって結論が変わるなら、対象・条件・例外を分ける。管理者向けは、確認する画面・設定名・期待値、または読み取り専用コマンドと結果の見方までを書く。未検証の値は埋めない。脆弱性記事は、対象の見分け方・修正版・緩和策を具体的にし、攻撃を再現する手順や入力は載せない。
>
> **図と表示**：タイトル・説明に合う記事専用の生成OGPと、内容の理解に使う生成図を分ける。説明のある節ごとに「その図で何が分かるか」を決め、必要な箇所の近くに置く。仕組みの節では、層と処理の流れを分けて見せる。要約・出典など図が役に立たない節には無理に置かない。図には短いラベル・代替文・キャプションを付け、本文だけでも結論を伝える。小更新の再利用は、図の出所・意味・表示が引き続き合う場合だけ。意味が変わった節は更新し、対象外の節の画像は触らない。
>
> **見せ方**：既存の紙面と共通スタイルを保つ。PCでは余白と列を使い、狭い画面では読み順を保って折り返す。実ブラウザーでPC幅とスマホ幅を見て、図・表のはみ出し、読めない文字、読んだ後に取る行動が分かるかを確かめる。遊び心は比較や切り替えなど理解につながる箇所に限定する。ポエムや飾りだけの画像は入れない。
>
> **提出を止める条件**：校正は `nanaism/yomiyasu` を実行し、修正前後を比べ、最終稿を検証する。必要な用語と別名を辞書で照合する。出典・図・校正・実ブラウザーの証拠が欠けるか、事実に疑問が残れば、記事をマージせず不足と次の確認を記録する。ツールがないことを「合格」扱いしない。

## 公開前の記録と手順

1. [AGENTS.md](./AGENTS.md) と対象記事を読み、公開URLと編集原本を確定する。通常記事は `public/<slug>.html`。別の原本があるレポートは原本だけを直し、一覧・RSS・検索索引などの生成物は手で編集しない。HTMLの言語、charset、viewport、およびページ固有のタイトルと説明を付ける。
2. 記事と必要な画像・辞書を同じ通常PRにまとめる。PR本文の検証欄には次の結果を記載する。記事のない資料変更では「対象外」と理由を書く。
   - **本文と一次資料**：変えた節、重要な主張の確認元、未確認点。既存記事なら変更しなかった範囲。
   - **本文図とOGP**：更新した節と図の対応、実寸・代替文・キャプション、PC/スマホの確認幅と結果、流用・省略した場合の理由。
   - **校正と辞書**：yomiyasuの版と実行結果、最終稿の照合、用語の追加・変更、または「用語辞書：変更なし」。非公開の入力・ログ・パスは載せない。
   - **テストとレビュー**：実行したテストと最終コミットのCI、出典・図の意味・表示のレビュー結果。未実施は「未確認」とする。
3. 自動検査は画像やメタデータの欠落などを検出する補助。図が説明になっているか、根拠が主張を支えるかはレビューする。必須項目が未確認・失敗、または最終コミットの必要なCI・レビューが未完ならマージしない。PRの作成と公開を混同しない。
4. マージ後は別工程として、認証なしで拡張子なしの公開URLと画像を実際に取得する。本文・OGP/Twitterメタデータと、画像の形式・寸法・PC/スマホの表示を照合する。確認できた段階と公開URLだけを報告し、SNSのプレビュー更新は断定しない。

## Design

- 記事ページの見た目は共通デザイン（`public/assets/site.css` / `public/assets/site.js`）を使う。インラインCSSをページごとに複製しない
- `<head>` に `<link rel="stylesheet" href="/assets/site.css">` を入れる。アクセント色は共通CSSで赤1色に固定されているため、ページ側では指定しない。`</body>` 直前に `<script type="module" src="/assets/site.js"></script>` を入れる
- 本文は `.wrap` で囲み、先頭に `.sitebar`（ブランド／一覧／RSS）を置く。見出しには `id` を付ける
- ページ固有の体裁は小さな `<style>` の上書きに留める。詳細は `design/site-design.md`

## Routing

Cloudflare Workers Static Assets の HTML handling により、`.html` はURLから省略します。

Examples:

- `public/zam.html` → `https://share.0g0.xyz/zam`
- `public/aws-news.html` → `https://share.0g0.xyz/aws-news`
- `public/memo/mysql.html` → `https://share.0g0.xyz/memo/mysql`

## Existing automation

- `scripts/generate-index.mjs` が `public/**/*.html` を再帰的に走査
- `.github/workflows/generate-index.yml` が index を自動更新
- `public/index.html` は生成物として扱う
- `public/assets/search/index-*.json` も生成物。サイト全体の全文検索は公開HTML本文だけを読み、検索時のみ索引を取得する。新ページは自動で検索対象になり、非公開原本やscript/JSONは索引に含めない
- `public/feed.xml`、`public/vulnerabilities-feed.xml`、`public/security-incidents-feed.xml`、`public/emergency-maintenance-feed.xml`、`.feed-state.json`、`.report-feed-state.json` も生成物として扱い、手編集しない
- RSSの購読URLは `https://share.0g0.xyz/feed.xml`。公開ページを追加・更新すると自動反映される
- ページの公開URLを固定GUIDとし、内容変更commitの日時で更新する。生成部分だけの再生成は更新にしない
- 脆弱性・事案の専用RSSは更新ごとの別GUID。各レポートのJSON `records` / `incidents` に実質的な追加・訂正をする際は `changes[].summary` に具体的な変更概要を同時に記録する（先頭・末尾追加どちらも可）。事案では対象IDも記録することを推奨（過去のID未記録の実質的履歴も扱う）
- 確認日時・並べ替え・UIのみの変更は専用RSSの新着にしない。履歴・GUID・日時は状態に保存し、同じ差分は重複配信しない。概要のない実質変更はビルドを停止するので、データ変更を含まない別の後続commitで該当差分の意味のある概要を加えて再実行する（事案では該当差分の全対象IDも指定）（元のデータ公開日時を維持）。未commitの実質データは状態保存前に停止する
- 専用RSSはGitの実際の掲載日時を復元する。履歴の日付を発生日と扱わず、過去項目を現在時刻で埋めない。詳細はREADMEのReport update RSSを参照
- タイトルなどは自動補完される。新規・更新対象の記事は記事専用のOGPと同一画像のTwitterメタデータを最終HTMLで確認し、共通画像への自動補完だけで合格にしない
- `<title>` と `meta description` をページごとに設定する
- 既存の生成コメント内は編集せず、独自OGPタグはコメント外に設定する
- 共通画像 `/assets/html-share-card-v1.png`（1200×630 PNG）は旧ページ等の予備。記事専用OGPの代わりにはしない
- 記事専用画像の幅・高さ・MIME type・altを実物に合わせて設定する

## Vulnerability report authoring

- `/vulnerabilities` の編集原本は `reports/vulnerabilities.source.html`。非配信の原本を更新し、既存HTMLカードと `vulnerability-report-data` JSONのID集合を一致させる。
- `public/vulnerabilities.html`、`public/assets/vulnerabilities/*.json`、`public/vulnerabilities/archive/*.html` は生成物で、直接更新しない。`node scripts/generate-index.mjs` が20件単位の軽量本文と静的な代替ページを生成する。
- 冒頭は既存の一覧優先順から短い3項目を生成し、元の確認ポイント全文を折りたたみに保持する。上部・下部のページ送りは同じ状態を使い、IDとaria-labelを分離する。JS無効/初期化失敗時は旧fragment一覧を開いたままにする。
- 全件検索索引は検索時のみ、本文JSONは該当ページ分だけ取得。旧 `/vulnerabilities#id`・検索/絞り込み・履歴・出典は維持する。JS無効/読込失敗時の全本文リンクも削らない。
- 通常/専用RSSは原本を読み、移行前の公開HTMLと新原本のGit履歴を連続して扱う。構造だけの変更を新しい脆弱性更新として配信しない。静的分割ページを通常RSSやトップ一覧に追加しない。
- 旧単体HTMLの未反映候補をそのまま公開ファイルへ上書きせず、最新原本に事実の差分だけを再baseして生成・テストする。

## Technology updates authoring

- `/technology-updates` の編集原本は `reports/technology-updates.source.html`。HTMLカードと `technology-update-data` JSONのID/categoryを一致させ、公式発表日・確認日・具体的な追加訂正履歴を保持する。
- `public/technology-updates.html`、`public/assets/technology-updates/*.json`、`public/technology-updates/archive*.html` と archive/history配下は生成物。直接編集せず `npm run build` で再生成する。
- 最新12件だけを初期表示し、本文は必要な12件chunk、全件metadataは絞り込み/ページ送り/古いanchor使用時、全文索引は検索時だけ取得する。過去の全本文・一次資料は12件単位の月別静的ページに残し、全履歴は20件ずつ残す。
- 製品・分野・変更種別のタグは `scripts/technology-tags.mjs` により毎回自動生成する。外部AI・追加料金不要。タグを事実の代わりにせず、本文のない属性を推測しない。新製品の判定はmoduleとtestsを合わせて更新する。
- 旧 `/technology-updates#id`、全過去を対象とするサイト全文検索、検索URL・Back/Forwardを維持する。JS無効/読込失敗でも月別アーカイブから全本文を辿れる。
- 通常RSSは原本の旧/新Git履歴を連続して扱う。原本のbyte-identical移動・自動タグ・表示構造だけの変更を新着にせず、静的アーカイブも独立ページとしてRSS/トップ一覧に加えない。既存の脆弱性・事案の内容をこの作業に含めない。

## Important

- `.git` やリポジトリ直下全体を Static Assets にしない
- Static Assets の対象は `./public` のみ
- 既存slugと衝突する場合は上書き前に内容を確認する

