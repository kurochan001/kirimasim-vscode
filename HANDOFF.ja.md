# kirimasim-vscode 開発引き継ぎ

[English](HANDOFF.md) · [README](README.ja.md) · [仕様書](docs/spec.ja.md) · [用語集](docs/glossary.ja.md) · [FAQ](docs/faq.ja.md) · 英語版が正本で、食い違ったときは英語版に従います。

2026年12月14日 · Claude Code 向け

最初に [仕様書](docs/spec.ja.md)、[入出力仕様](docs/interfaces.ja.md)、[受け入れ試験](docs/acceptance.ja.md) を確認してください。仕様案 0.2 にはシミュレーション、フォーマル、UNR の固定データと [Python の検査](tests/test_examples.py) があります。拡張機能と読取サービスは未実装です。

## 最初の作業

V0 の最初の目標は、`kirimasim.openResults` から[フォーマル例](docs/example/report.json)を開き、全体の未決着と `cp_10` の到達例を一緒に表示することです。回路図や検証器を用意せずに始められます。

1. ルートで `python3 tests/test_examples.py` を実行し、入力、UNR のハッシュ、通信例の整合を確認します。TypeScript の Workspace Extension と、Python 3.12 の標準ライブラリで動く結果読取サービスを試作します。最小版の VS Code と Python の選択理由を記録します。
2. `hello` で機能を確認し、`results.open`、`results.list`、`results.detail`、`results.close` を実装します。先に T01、T04、T08、T11、T22、T23、T27、T33 を自動試験にします。IPC-01 の通信例をサービス相手に再現し、実行 ID とカーソルは応答から取得します。
3. Tree View に Runs と Formal を追加します。結果に含まれない実行コードやソース位置を推定しません。`trace` はサンプル表にします。
4. シミュレーション結果と `directives`、フォークの VCD 参照、UNR の完了記録と3ファイルへ広げます。UI-09 で3種類を並べ、`MISS` と到達例が両立すること、証拠や来歴の欠落を補わないことを確認します。
5. V0 の該当試験を実施し、OS・ツール版・手順・未確認点を README と本ファイルに残します。実際に提供できる機能だけを利用可能と表示します。

## 境界と将来の作業

- 初期版では既存レポートの閲覧に集中します。サービス起動時にシミュレーション、フォーマル検証、UNR 解析を実行しません。
- V1 から実行、階層、bin・コードカバレッジ、回帰へ広げます。本体 P8 M1 の静的照会と P12 の行・分岐が使える版は、[参照した版](docs/interfaces.ja.md#1-参照した版) で確認してください。U0 の scan 用実行と波形・コード計測用実行を分けます。
- P13 は Surfer 連携、P14 は統合デバッグの提案です。このリポジトリの V0 と本体 P14 の M0 は別作業です。P14 にある設計 DB や Python サービスが既に存在するとは仮定しません。
- 非公開 RTL、ユーザーの絶対パス、認証情報、実案件のログや波形はテストデータに入れません。ライセンスは kirimasim と同じ `Apache-2.0 WITH LLVM-exception` です。依存を取り込む前に、このライセンスと両立するか確認します。公開予定と依存パッケージの選定は未確定です。
- 資料はすべて英語版（`X.md`）と日本語版（`X.ja.md`）を置き、英語版を正本とします。両方を同じコミットで直し、用語は[用語集](docs/glossary.ja.md)に合わせます。`tests/test_examples.py` は、入出力仕様の IPC-01 の通信例が両方の版で同じであることを検査します。
