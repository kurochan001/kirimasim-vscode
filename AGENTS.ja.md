# AGENTS.md：kirimasim-vscode で作業するコーディングエージェントへの案内

[English](AGENTS.md) · 英語版が正本です。

何かを変える前に [HANDOFF.ja.md](HANDOFF.ja.md) を読んでください。現在の状況、未確認の項目、既知の制限、このリポジトリの境界をまとめています。Claude Code は [CLAUDE.md](CLAUDE.md) を通して自動で読み込みますが、ほかのツールは自分で開く必要があります。Git で管理していない `HANDOFF.local.md` があれば、それも読んでください。そのコンピューターだけの情報で、Git には入れません。

## 検査

| 時期 | コマンド |
|---|---|
| 変更のたび | `./check.sh`。CI と同じ内容で、型検査、Python と TypeScript のテスト、翻訳、パッケージを確かめる |
| macOS からのプッシュ前 | 主作業ツリーでは [pre-push フック](scripts/pre-push)が [`./scripts/check-macos.sh`](scripts/check-macos.sh) を実行する。追加の作業ツリーやフックのない環境ではリベース後の最終コミットに対して自分で実行する。[設定方法](README.ja.md#ビルドと試験)を参照 |
| 拡張機能かサービスを変えた後 | `npm run test:vscode`。変数は [CI と結合試験](HANDOFF.ja.md#ci-と結合試験)のとおりに指定する。VS Code のウィンドウが開くので、同時に動かすのは1つだけにする |
| 実物のツールとの受け渡しを変えた後 | [`scripts/`](scripts) の `check-*.py` を、信頼できるツールで実行する |

拡張機能に新しいメッセージを加えたら、[翻訳ファイル](l10n/bundle.l10n.ja.json)に日本語も加えます。なければ `npm test` が失敗します。

## 文書

- `X.md` と `X.ja.md` は同じコミットで変え、用語は[用語集](docs/glossary.ja.md)に合わせます。
- コマンド、設定、実行時の設定、メッセージを変えたら、[リファレンス](docs/reference.ja.md)と[トラブルシューティング](docs/troubleshooting.ja.md)も直し、[CHANGELOG.ja.md](CHANGELOG.ja.md) に書き加えます。
- 確認の記録は[開発履歴](docs/history.ja.md)の末尾に、実行していないものも含めて書きます。[HANDOFF.ja.md](HANDOFF.ja.md) には現在の状況だけを残します。

## コミットとほかのリポジトリ

- コミットメッセージは英語で書きます。コーディングエージェントの名前を入れるときは、実際に作業したツールの名前にします。
- プッシュの前に fetch します。複数のセッションが `main` にプッシュするので、rebase して両方の変更を残してください。
- kirimasim、kirimaspice、フォーマル検証器などの関連リポジトリには、それぞれの決まりがあります。変える前に `AGENTS.md` か `CLAUDE.md` を読んでください。
- リリースは保守者が決めます。契約や提案書を待っている段階は、[次の作業](HANDOFF.ja.md#次の作業)にあります。
- 依存を加える前に、ライセンスが[このリポジトリのもの](README.ja.md#ライセンス)と両立するかを確かめます。
