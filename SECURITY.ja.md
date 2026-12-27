# セキュリティの方針

[English](SECURITY.md) · 英語版が正本で、これはその日本語版です。食い違ったときは英語版に従います。

## 脆弱性の報告

セキュリティの脆弱性は、GitHub の非公開の脆弱性報告を使って知らせてください。[このリポジトリ](https://github.com/kurochan001/kirimasim-vscode)の **Security** タブを開き、**Report a vulnerability** を選びます。セキュリティの問題について、公開の Issue を開かないでください。

報告を受け取ったことをお知らせし、調査したうえで、修正と公開の時期をあなたと調整します。

## 対象

拡張機能と、付属する Python の読み取りサービスが対象です。シミュレータの脆弱性は、[kirimasim のセキュリティの方針](https://github.com/kurochan001/kirimasim/blob/main/SECURITY.ja.md)に従って報告してください。どこの問題か分からない場合は、このリポジトリに報告してください。

## サポートする版

修正は `main` ブランチに入り、次の[リリース](https://github.com/kurochan001/kirimasim-vscode/releases)に含まれます。サポートするのは最新のリリースだけです。ファイルから入れた拡張機能を、VS Code は自動では更新しません。[新しい VSIX をインストール](README.ja.md#インストール)してください。

報告には、拡張機能の版（自分でビルドした場合は `git rev-parse HEAD` が表示するコミット）、VS Code の版、拡張ホストの OS を添えてください。ログからは個人情報とローカルのパスを取り除き、実際の案件の設計、結果、波形は添付しないでください。
