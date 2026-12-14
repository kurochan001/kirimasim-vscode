# kirimasim-vscode 開発引き継ぎ

[English](HANDOFF.md) · [README](README.ja.md) · [仕様書](docs/spec.ja.md) · [用語集](docs/glossary.ja.md) · [FAQ](docs/faq.ja.md) · 英語版が正本で、食い違ったときは英語版に従います。

2026年12月14日 · Claude Code 向け

最初に [仕様書](docs/spec.ja.md)、[入出力仕様](docs/interfaces.ja.md)、[受け入れ試験](docs/acceptance.ja.md) を確認してください。仕様案 0.2 にはシミュレーション、フォーマル、UNR の固定データと [Python の検査](tests/test_examples.py) があります。読取サービスと拡張機能は実装中です。[進捗](#進捗)を見てください。

## 最初の作業

V0 の最初の目標は、`kirimasim.openResults` から[フォーマル例](docs/example/report.json)を開き、全体の未決着と `cp_10` の到達例を一緒に表示することです。回路図や検証器を用意せずに始められます。

1. ルートで `python3 tests/test_examples.py` を実行し、入力、UNR のハッシュ、通信例の整合を確認します。TypeScript の Workspace Extension と、Python 3.12 の標準ライブラリで動く結果読取サービスを試作します。最小版の VS Code と Python の選択理由を記録します。
2. `hello` で機能を確認し、`results.open`、`results.list`、`results.detail`、`results.close` を実装します。先に T01、T04、T08、T11、T22、T23、T27、T33 を自動試験にします。IPC-01 の通信例をサービス相手に再現し、実行 ID とカーソルは応答から取得します。
3. Tree View に Runs と Formal を追加します。結果に含まれない実行コードやソース位置を推定しません。`trace` はサンプル表にします。
4. シミュレーション結果と `directives`、フォークの VCD 参照、UNR の完了記録と3ファイルへ広げます。UI-09 で3種類を並べ、`MISS` と到達例が両立すること、証拠や来歴の欠落を補わないことを確認します。
5. V0 の該当試験を実施し、OS・ツール版・手順・未確認点を README と本ファイルに残します。実際に提供できる機能だけを利用可能と表示します。

手順2で先に自動試験にする8件です。

| 試験 | 要求 | 確かめること |
|---|---|---|
| T01 | IO-03 | `docs/example/report.json` を開くと Runs と Formal が期待どおりに表示され、検証器は起動しない |
| T04 | IO-03 | サンプル3、ラベルの重複、対象0件をそれぞれ不整合として通知する |
| T08 | IO-01 | 未知の schema、重複キー、途中で切れた JSON、同名の別種ファイルを隔離する |
| T11 | IPC-01 | 非対応の通信版と、読取中のサービス終了。再接続では再交渉する |
| T22 | ENV-03 | 信頼されていないフォルダーでコマンドを直接呼んでも、Python も CLI も起動しない |
| T23 | ENV-04〜06 | Python の欠落、無効な参照、許可範囲外へのリンク、コマンド URI |
| T27 | IO-03 | 深さ1・2・256・257、真偽値の `sample`、壊れた trace、別ラベルの VCD |
| T33 | IPC-01 | 通信例の2ページ、A → B → A、フィルター変更、失効したカーソル |

## 進捗

2026年12月14日時点です。最初の作業の手順1〜4を実装し、手順5は一部を終えました。V0 はソースから試せます。VSIX の配布や Marketplace への掲載はまだ行っていません。

- [`service/`](service) は、Python 3.12 の標準ライブラリで動く読取サービスです。フォーマル2方式のレポート、カバレッジの `directives` を含むシミュレーション結果、UNR U0 の実行ディレクトリについて、`hello`、`results.open`、`results.list`、`results.detail`、`results.close` を実装しています。[通信例](docs/interfaces.ja.md#v0-の通信例)をそのとおりに再現します。
- [`src/`](src) は Workspace Extension です。Runs・Formal・Coverage / UNR・比較のビュー、読み取り専用のテキストによる詳細（`trace` はサンプル表）、根拠付きの UI-09 の比較、Python もツールも起動しない制限モード、英語と日本語のメッセージがあります。
- T05 の `drive` の実行を `docs/example/runs/example/drive-*.json` と `docs/example/scan-drive/` として同梱しました。`idle` の scan と同じ版の kirimasim-unr を Python 3.12.14 で使って作りました。`idle` の scan も作り直し、同梱の `points.json` と `report.json` が完全に再現することを確かめました。

![VS Code のウィンドウには、Runs、Formal、Coverage / UNR、比較の4つのツリー表示、trace をサンプルの表で示す読み取り専用の詳細タブ、コマンドと設定がある。拡張機能ホストで動く src/ の TypeScript は、コマンド、信頼の確認、ファイルの監視、RUN-05 を受け持つ extension.ts、ツリーの項目、詳細、trace の表を作る views.ts、details.ts、format.ts、UI-09 の compare.ts と names.ts、ルートごとの開いた実行を持つ runs.ts、信頼したルートごとに必要なときにサービスを1つ起動する services.ts、IPC-01 の接続を受け持つ client.ts、framing.ts、generation.ts。接続は待受ポートを使わず、標準入出力で1行1件の JSON を、フォルダーを --root にした python3 -I -B service/main.py とやり取りする。Python 3.12 標準ライブラリの読取サービスでは、main.py が古い Python を拒否し、server.py、runs.py、errors.py が hello、results の各メソッド、上限、カーソルを扱い、strictjson.py と check.py が JSON を厳密に読み、読取器の formal.py、simulation.py、unr.py が概要、ビュー、項目の詳細を返し、paths.py がすべての読み込みをルートの中に限って外へのリンクを拒む。ワークスペースフォルダーの結果ファイルは読むだけ。](docs/diagrams/v0-code-map.ja.svg)

| 選択 | 理由 |
|---|---|
| VS Code `^1.90.0` | `@types/vscode` 1.90 でコンパイルしており、使う API はすべてそれより古い版からあります。ワークスペースの信頼（1.57）、`vscode.l10n`（1.73）、Tree View、テキスト文書の内容提供、ファイル監視です。試したのは VS Code 1.150 だけで、下限そのものは未確認です |
| Python 3.12 以降 | 仕様が Python 3.12 を挙げており、UNR のデータを書いた kirimasim-unr もこの版で動きます。サービスは標準ライブラリだけを使います。古い Python では `service/main.py` が1行の説明と終了値3で止まり、拡張機能は `UNAVAILABLE` と表示します。3.12.14 と 3.14.7 で試しました |
| 実行時の npm パッケージなし | 使うのは [README](README.ja.md#ライセンス) に挙げた開発用パッケージだけです。`@vscode/test-electron` は取り込まず、`npm run test:vscode` はインストール済みの VS Code を起動します |
| ルートごとに1つのサービス | ワークスペースフォルダーで最初に開いたときに、そのフォルダーを `--root` としてサービスを起動し、参照はすべてその中で解決します（ENV-06）。フォルダーを外すと、そのサービスだけを止めます |
| 上限 | 1行 1 MiB、ファイル 64 MiB、JSON の深さ 64、1ページ 500 件です。ファイルの上限は設定 `kirimasim.maxFileMegabytes` に従います。それぞれを決める設定とサービスのオプションは[上限の表](docs/interfaces.ja.md#障害時の扱い)にあります |

`npm ci` の後、`./check.sh` は Python の試験62件、TypeScript の試験27件、翻訳の検査を実行します。macOS 27.2（arm64）、Python 3.12.14 と 3.14.7、Node.js 26.13 と、Linux x86-64、Python 3.12.16、Node.js 24.24.0 で通りました。

`npm run test:vscode` は [統合試験](test/vscode/suite.ts) を信頼した状態と制限モードで1回ずつ実行します。macOS 27.2（arm64）の VS Code 1.150 で、Python 3.14.7 では3回、3.12.14 では1回通りました。未保存の編集時の比較、再接続前の選択、ルートをまたぐ比較の確認もこれに含まれます。

| V0 の試験 | 状態 | 場所 |
|---|---|---|
| T01 | 自動化済み | `test_reader_formal`、VS Code の試験 |
| T02、T03、T04、T27、T28 | 自動化済み | `test_reader_formal` |
| T05 | 自動化済み | `test_reader_unr`、VS Code の試験 |
| T06、T29、T30 | 自動化済み | `test_reader_unr` |
| T07、T26 | 自動化済み | `test_reader_simulation` |
| T08 | 自動化済み | `test_reader_unr`、`test_reader_ipc`、VS Code の試験 |
| T10 | 自動化済み | `test_reader_ipc`（501件）、`client.test`（A → B → A） |
| T11、T33、T34 | 自動化済み | `test_reader_ipc`、`client.test` |
| T22 | 自動化済み | 制限モードでの VS Code の試験 |
| T23 | 自動化済み | `test_reader_ipc`（参照とコマンド URI）、`client.test`（Python がない、または古い）、`compare.test`（コマンドリンクの形のラベルも通知ではテキストのまま） |
| T31 | 自動化済み | `compare.test`、VS Code の試験 |
| T09 | 一部 | ファイル番号だけの位置ではファイルを開かないこと（VS Code の試験）。V0 の入力にはソース表がないので、T09 の結び付けや変更後の RTL はまだ起こりません |
| T32 | 一部 | 変更・削除・未保存の入力、glob の文字を含む名前、外部へのリンクで証拠を表示しないこと。詳細のタブは、表示するたびと、入力に未保存の編集が付いたり消えたりしたときに読み直し、再接続の後に別の項目を表示しないこと（`test_reader_ipc`、VS Code の試験）。V0 は RTL を開かないので、失効させる装飾はまだありません |
| T35 | 一部 | 読取中のルート削除と仮想ルート（VS Code の試験）。秘密に見える引数を画面で伏せること。標準エラーの原文、例外の本文、未知の応答 ID を診断ログに残さないこと（`compare.test`、`client.test`、`test_reader_ipc`）。信頼の付与はコードで扱っていますが、試験からは信頼を与えられないので未試験です |
| T18 | まだ対象外 | V0 の入力にはソース表がないので、拡張機能は RTL を開かず、元の位置と理由を示します（MAP-01） |
| T21 | 一部 | 同じファイルを持つ手元の2つのルートが、それぞれのサービスを使うこと（VS Code の試験）。WSL と SSH は試していません |
| T24 | 一部 | 絞り込み後の件数と、テキストで読める状態（VS Code の試験）。キーボード操作とハイコントラストは手で確認します |

未確認の点です。

- WSL2 と Remote SSH は試していません。拡張機能は `vscode.env.remoteName` があるときだけ `vscode-remote` のフォルダーを受け付けます。そのとき拡張機能のホストがリモート側で動く、という前提です。
- Linux では [CI](.github/workflows/ci.yml)（Ubuntu 24.04）で `check.sh` が通りますが、VS Code の中で動かす試験は macOS でしか実行していません。下限の VS Code 1.90 は試していません。
- UI-03 はインスタンスでの絞り込みも求めています。通信の `filter` には `kind` と `status` しかないので、V0 は種類で絞り込みます。例題のインスタンスは1つだけです。
- アクティビティバーのアイコン `media/kirimasim.svg` は仮のもので、VSIX は作っていません。
- 上限の 64 MiB に近いファイルの解析には数秒かかり、1 GB を超えるメモリーを使うことがあります。サービスは要求を1件ずつ処理するので、その間ほかの要求は待ちます。
- 比較の選択画面では、実行ごとに先頭5,000件までを表示し、上限を超えた場合は通知します。ツリーでは全件をページごとに閲覧できます。

## 境界と将来の作業

- 初期版では既存レポートの閲覧に集中します。サービス起動時にシミュレーション、フォーマル検証、UNR 解析を実行しません。
- V1 から実行、階層、bin・コードカバレッジ、回帰へ広げます。本体 P8 M1 の静的照会と P12 の行・分岐が使える版は、[参照した版](docs/interfaces.ja.md#1-参照した版) で確認してください。U0 の scan 用実行と波形・コード計測用実行を分けます。
- P13 は Surfer 連携、P14 は統合デバッグの提案です。このリポジトリの V0 と本体 P14 の M0 は別作業です。P14 にある設計 DB や Python サービスが既に存在するとは仮定しません。
- 非公開 RTL、ユーザーの絶対パス、認証情報、実案件のログや波形はテストデータに入れません。ライセンスは kirimasim と同じ `Apache-2.0 WITH LLVM-exception` です。依存を取り込む前に、このライセンスと両立するか確認します。開発用パッケージは [README](README.ja.md#ライセンス) に記載しています。拡張機能のパッケージ配布は別途検討します。
- 資料はすべて英語版（`X.md`）と日本語版（`X.ja.md`）を置き、英語版を正本とします。両方を同じコミットで直し、用語は[用語集](docs/glossary.ja.md)に合わせます。`tests/test_examples.py` は、入出力仕様の IPC-01 の通信例が両方の版で同じであることを検査します。
