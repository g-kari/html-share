# 記事の品質チェック

新しく追加・編集した記事に限り、GitHub PR の article-quality とローカルの pre-commit が同じ条件を確認します。未編集の記事に一括修正はかかりません。

## 機械で止める条件

- HTML5、言語、UTF-8、端末幅の viewport、タイトル、説明文、公開先に一致する canonical、本文の h1 が必要です。
- 記事専用の同じ HTTPS 画像 URL を og:image と twitter:image に置き、両方に内容を説明する代替文を付けます。
- 本文に少なくとも1点、figure / figcaption で囲んだ説明画像が必要です。img は説明する alt と src が必要。同一サイト内の画像はコミット対象に含めます。ラベルの付いたインライン SVG 図も可。タイトル帯、OGPと同じ画像、ロゴ・アイコン等、非表示、説明のない図は数えません。
- 公開一覧、エラー・デモページ、用語集と分割レポートの生成物は対象外です。RSS/SNS補完・用語リンクの自動再生成だけの差分も対象外です。

最低条件を満たしても、図の内容と位置に意味があるか、説明が正確か、必要な節ごとに図があるかは人が確認します。節別の図解、モバイルとPCでの表示、校正、出典、用語辞書の判断は AGENTS.md の出版チェックに従います。外部画像 URL の実取得はネットワークに依存するので、CI では行いません。

## コミット前にも有効にする

    npm ci --ignore-scripts
    git config --local core.hooksPath .githooks

既存の hooksPath が設定されている場合は、上書きせず既存の pre-commit から以下の同じコマンドを呼び出してください。

    node scripts/check-article-quality.mjs --staged

記事と画像を git add した内容でチェックします。指摘が出たら、記事・画像を直し、再度 git add してからコミットしてください。GitHubで編集した場合も PR でチェックされます。

GitHub の branch ruleset に article-quality を必須として追加する管理設定は含めません。CIの失敗表示と、管理設定によるマージの強制禁止は別です。
