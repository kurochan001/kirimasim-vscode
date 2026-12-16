# kirimasim-vscode 開発引き継ぎ

[English](HANDOFF.md) · [README](README.ja.md) · [仕様書](docs/spec.ja.md) · [用語集](docs/glossary.ja.md) · [FAQ](docs/faq.ja.md) · 英語版が正本で、食い違ったときは英語版に従います。

2026年12月17日 · Claude Code 向け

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

2026年12月17日時点です。最初の作業の手順1〜4を実装し、手順5は一部を終えました。V0 はソースから試せます。VSIX の配布や Marketplace への掲載はまだ行っていません。

- [`service/`](service) は、Python 3.12 の標準ライブラリで動く読取サービスです。フォーマル2方式のレポート、カバレッジの `directives` を含むシミュレーション結果、UNR U0 の実行ディレクトリについて、`hello`、`results.open`、`results.list`、`results.detail`、`results.close` を実装しています。[通信例](docs/interfaces.ja.md#v0-の通信例)をそのとおりに再現します。
- [`src/`](src) は Workspace Extension です。Runs・Formal・Coverage / UNR・比較のビュー、読み取り専用のテキストによる詳細（`trace` はサンプル表）、根拠付きの UI-09 の比較、Python もツールも起動しない制限モード、英語と日本語のメッセージがあります。
- T05 の `drive` の実行を `docs/example/runs/example/drive-*.json` と `docs/example/scan-drive/` として同梱しました。`idle` の scan と同じ版の kirimasim-unr を Python 3.12.14 で使って作りました。`idle` の scan も作り直し、同梱の `points.json` と `report.json` が完全に再現することを確かめました。

![VS Code のウィンドウには、Runs、Formal、Coverage / UNR、比較の4つのツリー表示、trace をサンプルの表で示す読み取り専用の詳細タブ、コマンドと設定がある。拡張機能ホストで動く src/ の TypeScript は、コマンド、信頼の確認、ファイルの監視、RUN-05 を受け持つ extension.ts、ツリーの項目、詳細、trace の表を作る views.ts、details.ts、format.ts、UI-09 の compare.ts と names.ts、ルートごとの開いた実行を持つ runs.ts、信頼したルートごとに必要なときにサービスを1つ起動する services.ts、IPC-01 の接続を受け持つ client.ts、framing.ts、generation.ts。接続は待受ポートを使わず、標準入出力で1行1件の JSON を、フォルダーを --root にした python3 -I -B service/main.py とやり取りする。Python 3.12 標準ライブラリの読取サービスでは、main.py が古い Python を拒否し、server.py、runs.py、errors.py が hello、results の各メソッド、上限、カーソルを扱い、strictjson.py と check.py が JSON を厳密に読み、読取器の formal.py、simulation.py、unr.py が概要、ビュー、項目の詳細を返し、paths.py がすべての読み込みをルートの中に限って外へのリンクを拒む。ワークスペースフォルダーの結果ファイルは読むだけ。](docs/diagrams/v0-code-map.ja.svg)

| 選択 | 理由 |
|---|---|
| VS Code `^1.90.0` | `@types/vscode` 1.90 でコンパイルしており、使う API はすべてそれより古い版からあります。ワークスペースの信頼（1.57）、`vscode.l10n`（1.73）、Tree View、テキスト文書の内容提供、ファイル監視です。下限は Ubuntu 24.04 で確認しました |
| Python 3.12 以降 | 仕様が Python 3.12 を挙げており、UNR のデータを書いた kirimasim-unr もこの版で動きます。サービスは標準ライブラリだけを使います。古い Python では `service/main.py` が1行の説明と終了値3で止まり、拡張機能は `UNAVAILABLE` と表示します。3.12.14 と 3.14.7 で試しました |
| 実行時の npm パッケージなし | 使うのは [README](README.ja.md#ライセンス) に挙げた開発用パッケージだけです。`@vscode/test-electron` は取り込まず、`npm run test:vscode` はインストール済みの VS Code を起動します |
| ルートごとに1つのサービス | ワークスペースフォルダーで最初に開いたときに、そのフォルダーを `--root` としてサービスを起動し、参照はすべてその中で解決します（ENV-06）。フォルダーを外すと、そのサービスだけを止めます |
| 上限 | 1行 1 MiB、ファイル 64 MiB、JSON の深さ 64、1ページ 500 件です。ファイルの上限は設定 `kirimasim.maxFileMegabytes` に従います。それぞれを決める設定とサービスのオプションは[上限の表](docs/interfaces.ja.md#障害時の扱い)にあります |

2026年12月17日、`6221d99` を基にした作業ツリーで `./check.sh`（Python の試験68件、TypeScript の試験28件、翻訳の検査）と `npm run test:vscode`（信頼済み・制限モード）が通りました。統合試験では英語表示と Default High Contrast を設定した一時プロファイルを使います。

| ホスト | Python | Node.js | デスクトップ版 VS Code |
|---|---|---|---|
| macOS 27.2.1 arm64 | 3.12.14、3.14.7 | 26.13.1 | 1.151.0 |
| Ubuntu 24.04 arm64、Xvfb | 3.12.3 | 24.12.0 | 1.90.0 |

T35 の信頼付与は `KIRIMASIM_TEST_GRANT_TRUST=1 npm run test:vscode` で確認します。制限モードで開いた試験専用のウィンドウで、90秒以内に Trust を選びます。信頼を与えただけではサービスは起動せず、結果を明示的に開くと起動します。この対話試験は Ubuntu で通りました。

T28 は任意の[フォーマル計画](docs/example/formal-plan.json)を照合します。対象と仮定の過不足を元の判定と分けて示し、計画が変わると証拠を無効にします。UI-03 は種類とインスタンスの完全なパスを組み合わせて絞り込み、エスケープ識別子とページ送りに対応します。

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
| T35 | 自動・対話試験 | 読取中のルート削除と仮想ルート（VS Code の試験）。秘密に見える引数を画面で伏せること。標準エラーの原文、例外の本文、未知の応答 ID を診断ログに残さないこと（`compare.test`、`client.test`、`test_reader_ipc`）。信頼付与は上記の対話試験で確認 |
| T18 | 一部 | [位置の試験](docs/acceptance.ja.md#ソース座標t14t18t31)で UTF-8 のバイト単位の列番号、マクロ呼び出し、不明な座標を確認。ソース表がない場合は元の位置と理由を表示。UTF-16 の位置への移動は未試験 |
| T21 | 一部 | 同じファイルを持つ手元の2つのルートが、それぞれのサービスを使うこと（VS Code の試験）。SSH は下記の試験が通り、WSL2 は未試験です |
| T24 | 自動試験とキー操作 | ハイコントラスト、絞り込み後の件数、読み上げ用ラベルを検査。Xvfb 上でキー操作により cover-property と `tb.dut` で絞り込み、Formal で End と Enter を使って `cp_11` を開き、詳細の `NOT_REACHED` を確認 |

| 試験入力 | SHA-256 |
|---|---|
| `docs/example/report.json` | `765db751a11a225473d4b6dbc4911e1c4c354d6f858153581a21205e314f51ec` |
| `docs/example/formal-plan.json` | `77620d1feed96ac13d27141a8592c374078b6368ce7a19473b3c4c36b0c64ace` |
| `test/fixtures/design.sv` | `4713a3a0d32c0d1641c8eb899a1f493147bce1bf8c8e9871ce2551b3ebf00918` |

### V0 の完了判定と残作業

手元の例で[仕様書第7節](docs/spec.ja.md#7-実装順と完了条件)の閲覧に関する条件を満たしました。T09、T18、T32 のうち RTL のソース表を必要とする操作は現行の入力形式では対象外です。T21 の WSL2 の確認が残るため、V0 は実装中とします。Windows 11 から同じ相対パスのファイルを持つリモート側の2ルートを開き、サービスのホストと参照先を照合し、一方を外しても他方を使えることを確認します。

T21 の SSH 部分は macOS の VS Code 1.151.0 と Remote SSH 0.128.0 から Ubuntu 24.04.5 arm64 に接続して通りました。Linux 側の拡張機能ホストでは `remoteName=ssh-remote`、URI は `file` でした。両ホストの同じ絶対パスの下に `a/report.json` と `b/report.json` を用意しました。Mac では元のトップ `fsm` を保持し、Linux 側だけ `remote_a`、`remote_b` に変えました。別々のサービスが Linux 側のトップを読み、ルートをまたぐ比較を拒否しました。b の削除後はそのサービスだけが解放され、a では引き続き `cp_10` の詳細を取得できました。

- WSL2 の試験に必要な Windows 11 ホストは手元にありません。
- [CI](.github/workflows/ci.yml) は VS Code の外で動く試験を実行します。上記のデスクトップ版の試験は手元で実行しました。
- アクティビティバーのアイコン `media/kirimasim.svg` は仮のもので、VSIX は作っていません。
- 読取サービスは要求を1件ずつ処理します。大容量ファイルの初回読込には数秒かかり、その間ほかの要求は待ちます。
- 比較の選択画面では、実行ごとに先頭5,000件までを表示し、上限を超えた場合は通知します。ツリーでは全件をページごとに閲覧できます。

### 性能と V1 の CLI 連携試験

`python3 -B scripts/benchmark-reader.py` を毎回新しいプロセスで実行します。macOS 27.2.1 arm64、Python 3.14.7 で、58万件（64,737,878 バイト）のカバレッジを生成し、`6221d99` と作業ツリーを交互に3回ずつ測った中央値です。

| 測定項目 | 変更前 | 変更後 |
|---|---:|---:|
| 初回読込 | 6.485 秒 | 5.230 秒 |
| 絞り込みなしで先頭10ページ、各500件の取得 | 2,796.13 ms | 1.50 ms |
| プロセスの最大常駐メモリー | 1,431.1 MiB | 939.9 MiB |

読取処理だけを測り、通信のための変換と VS Code の描画は含めません。項目 ID は元の順序から求め、各ビューは直近の絞り込みに該当する位置だけを保持します。初回読込では引き続き文書全体を解析します。

信頼できる実行ファイルを指定して `python3 -I -B scripts/check-v1.py /path/to/kirimasim` を実行します。この開発用試験は一時ディレクトリに[試験用 RTL](test/fixtures/design.sv) を置き、`inspect` で T13・T40 のパス、宣言範囲、ポート位置、パラメーターの上書きを確認します。続いて別にシミュレーションを実行し、結果とカバレッジを開き直します。macOS の kirimasim 0.6.2（`4d6d229a5d5d`）で成功しました。CLI が生成した設計情報の JSON をサービスで開けることも確認します。

### V1 の進捗

V1 の最初の機能は、保存した `kirimasim.introspect/1` を表示する設計ビューです。「結果を開く」で [design.json](docs/example/design.json) を開きます。各インスタンス直下の子を宣言順にページ単位で読みます。項目を選ぶとポート、パラメーター、定義位置を表示します。保存した結果からソースの同一性は確認できません。ソースへの移動と実行中の値の表示は未対応です。

`c15ca4c` からの作業ツリーを macOS の Python 3.12.14、Node.js 26.13.1、VS Code 1.151.0 で試験し、T13 と T40 が通りました。全体では Python 72件、TypeScript 30件、デスクトップの両モードで成功しました。保存した例の SHA-256 は `d36e31efa219d73a4fcb445a3f40cb3be29d659b654e1ab8cef6534bb806ed98` です。README のコマンドを kirimasim 0.6.2 で実行し、結果を整形しました。読取試験では一部の階層だけを含む出力や不正な入力、デスクトップ試験ではエスケープ名、宣言範囲、空ポート、X/Z、上書き元を確認しました。

同じ macOS の環境で `38cc5b1` からの作業ツリーの T14 が通りました。Python 77件、TypeScript 32件、翻訳検査、デスクトップの両モードで成功しました。[coverage.json](docs/example/coverage.json)（SHA-256 `093bdebab01bed72727c414f2982a0bc3a777cbae3982a0948fee4e79c205533`）を再現するには、空の一時ディレクトリに [coverage.sv](test/fixtures/coverage.sv) をコピーし、そこで kirimasim 0.6.2（`f49ffb9c1485`）を使って `kirimasim --state=4 --top=coverage_demo --result=result.json --coverage=coverage.json --code-coverage=line,branch coverage.sv` を実行します。デスクトップ試験では bin のしきい値と分岐の両側を確認します。読取試験では符号なし64ビットのカウンター、中断、default bin だけのケースも扱います。後続のコード計測の定義は未対応と表示し、その行を読み飛ばします。

回帰テストビューと[試験用の組](docs/example/regression)で T15・T36 を確認しました。`b617e30` からの作業ツリーを macOS で試験し、Python 86件、TypeScript 34件、翻訳検査、デスクトップの両モードで成功しました。完了状態、選択範囲、一部読取を区別します。試行の識別子が重複した場合は該当する行をすべて除外します。試行ログは明示的な操作で先頭部分をプレビューできます。同梱例にはログを含めません。

| 入力 | SHA-256 |
|---|---|
| `docs/example/regression/regression.json` | `6454a01a82f1eddea0f2360429f966d0f9b7b5f80a734086c79f8eaff4bb976b` |
| `docs/example/regression/results.jsonl` | `7380cd14e3940ec56948635eb918f3355a1e5f0473c2e6af160584d3a98c937f` |

kirimasim-regress 0.1.0.dev0（`d0baa336`）の一時コピーで Python 3.14.7 と openpyxl 3.1.5 を使い、出力を読めることも確認しました。`KIRIMASIM_REGRESS_JUNIT_ARTIFACTS` に新規ディレクトリを指定して同プロジェクトの `test_the_junit_check_at_one_and_four_places` を実行し、`out-1` と `out-4` を開きます。どちらも seed 1 の成功、seed 2 の失敗、同じ seed 2 の診断再実行の成功が別々に表示され、失敗した試行のログで seed を確認できました。拡張機能に依存パッケージは追加していません。

macOS の再試験のうち1回で、拡張ホストが正常に終了した後も試験用の VS Code プロセスが残りました。新しい一時プロファイルで両モードの成功を再確認しました。試験ランナーは180秒で時間切れになったら自身が起動した試験用プロセスを終了させ、エラーを報告します。試験記録が成功でも、プロセスの正常終了を必須にしています。終了コード77と、終了要求に応じない試験用プロセスに対する短縮した時間切れを再現し、両方が意図どおり失敗になりました。

[V1 のコマンド](README.ja.md#kirimasim-を実行するv1)でシミュレーション、静的な設計解析、拡張機能自身が開始した実行の停止ができます（T12・T37）。[実行サービス](service/kirimasim_reader/execution.py)は1回の実行につき専用の接続を1つ使います。既定の読取サービスとの独立性を保ってください。[Jobs](src/jobs.ts) がダイアログと進捗を扱います。クライアントは状態を定期照会し、切断した要求は再送しません。

2026-12-17 に `853d4d3` を基にした作業ツリーを macOS 27.2.1 arm64、Python 3.12.14 と 3.14.7、Node.js 26.13.1 で試験し、Python 96件と TypeScript 39件に合格しました。Python 3.12.14 で VS Code 1.151.0 の両モードに合格しました。制限モードからの新コマンドの直接呼び出しを含みます。kirimasim 0.6.2（`f49ffb9c1485`）の任意試験では両出力を再度開き、4インスタンスとシミュレーションの引数、コードカバレッジを確認しました。入力 `design.sv` の SHA-256 は `4713a3a0d32c0d1641c8eb899a1f493147bce1bf8c8e9871ce2551b3ebf00918` です。

[T12 と T37 の試験](docs/acceptance.ja.md#t12-と-t37-の再現手順)は確認の判定ロジック、POSIX 子プロセスの実際の終了、PID 再利用の模擬、クライアント接続の独立性、通信断を扱います。後述の Ubuntu のデスクトップ試験では対話操作も確認しました。版情報は識別できた結果に含まれていれば取得します。読める結果がない場合も実行ファイルのハッシュを記録します。

[UNR 計画をスキャン（U0）](README.ja.md#unr-計画をスキャンするv1)で T38 を実装しました。[事前検査](service/kirimasim_reader/scan.py)は参照版の U0 仕様に従います。非互換のオプションをツール起動前に表示し、開く前に scan の manifest と確認済みの入力を照合します。新規の子ディレクトリ `scan/` はスキャナーが作成します。後続版の計画拡張と `analyze` はこのコマンドの対象外です。

2026-12-17 に `8916453` を基にした作業ツリーを上記の Python 2版で検査し、Python 104件、TypeScript 40件、翻訳検査に合格しました。macOS で VS Code 1.151.0 の両モードに合格しました。信頼済みのデスクトップ試験は実際の未保存文書、ダイアログへの自動応答、試験用スキャナーを使います。後述の Ubuntu の試験では実際の確認ダイアログも操作しました。

[T38 の CLI 試験](docs/acceptance.ja.md#t38-の再現手順)は Python 3.12.14、kirimasim 0.6.2（`f49ffb9c1485`）、kirimasim-unr 0.1.0.dev0（`ac8f5778` と `56fec6f` の一時コピー）で合格しました。どちらも拡張機能の事前検査で計測付きの入力を拒否しました。通常実行では HIT 1件、MISS 1件、NOT_RUN 2件、候補0件になりました。元の結果に変更はありません。

| `test/fixtures/unr` の T38 入力 | 新規の実行ディレクトリ名を入れる前の SHA-256 |
|---|---|
| `gate.sv` | `a877bf7fed012f3817448af138f805ad3b118c5fb903c840b5d6abcccec8de98` |
| `tb.sv` | `544c280cc1ceaea3bc4c0795e6765d233ca1dd19efe13e223d805ea954a693e3` |
| `plan.json` | `401d9afa86f1bf6bd638d6ce4e7c01326db033fc7d9c2c7420aea2443e183fe4` |

[フォーマル検証を実行](README.ja.md#フォーマル検証を実行するv1)では Native と InFormal を別々に確認して実行できます。フォークの補助実行ファイルも検査します。トップ・深さ・方式が違うレポートは自動では開きません。判定とプロセスの終了コードの矛盾は別に報告します。フォーマルの `results.open` にレポートのパスとハッシュを追加し、英日の IPC-01 の例と再生試験で確認しました。

`3606e98` を基にした作業ツリーで、同じ Mac の Python 3.12.14 と 3.14.7 を使い、Python 108件、TypeScript 40件に合格しました。デスクトップ試験はダイアログの自動応答と一時的な実行ファイルを使い両モードで合格しました。これとは別に、下記の Mac 用バイナリで[検証器2方式の試験](docs/acceptance.ja.md#v1-フォーマル実行の確認)に合格しました。Native の版表示は 0.1.0、slang 12.2.0+0、Z3 5.3.3.0 です。フォークのチェックアウトは `2e6dd92` でした。4引数で生成したレポートはビルドを識別できないため、試験したバイナリのハッシュを記録します。

| ファイル | SHA-256 |
|---|---|
| `kirimasim-formal-native` | `abac994f6cb07c6ac79cfd79159f3c7b49dfbff2af45649e8d748ddcf214f03c` |
| `kirimasim-formal` | `fcc299877a6a6a2ccc2a5f60393c8cd73386c9c950d918d3014f712bcbe5fab7` |
| `informal` | `8fc3ad55b4453ce3df1a5e4a211684457290269f72d103e7f5d549d587996a2d` |
| 一時的に違反を入れた `gate.sv` | `1c31fd022d0409ae029a32fbee3ead36e7553c9f0c92155ad01064dcca571e35` |

深さ3で両方式が一致しました。T38 の元の DUT は COVERED で終了コード0です。アサーション追加後は両方とも FAILED で終了コード1になり、到達例2件と反例が残りました。Native のトレースと InFormal の VCD 参照を再度開けました。再生と深さを超えた証明は試験していません。

[実行記録の表示](README.ja.md#実行記録を確認するv1)は UI-01、UI-08 と、T37・ENV-05 の切断後の確認に対応します。[実行記録の読取](service/kirimasim_reader/records.py)には読取用の接続だけを使います。手動で開き直すと完了記録を再確認します。記録された終了コードと実行時の実測値を区別し、ログは表示前にブロックごとに検査します。機密情報をすべて伏せられる保証はありません。元のファイルは非公開で管理してください。

2026年12月17日、`4f17501` を基にした作業ツリーで macOS arm64、Python 3.12.14・3.14.7、Node.js 26.13.1 を使い、Python 121件と TypeScript 44件が通りました。VS Code 1.151.0 の両モードは Python 3.12.14 で通りました。デスクトップ試験では両方のログを読み、再接続後の古い操作の拒否、模擬タイムアウト後の再試行、差し替えたログの非表示を確認しました。プロセス試験では実際に標準入出力の接続を切り、保存された取消記録の読取が信号を送らないことを確認しました。

任意の CLI 試験3本で kirimasim 0.6.2（`00e538d1f030`）、kirimasim-unr 0.1.0.dev0（`ac8f5778`）、上表と同じフォーマル用実行ファイル3本を使い、保存済みの出力を実行記録から開き直しました。フォーマルは両方式で想定どおり到達例と反例が残りました。

### 2環境での V1 デスクトップ試験

2026年12月17日、`5d88957` を基にした作業ツリーで、下記の両環境で `./check.sh`（Python 121件、TypeScript 44件、翻訳検査）と `npm run test:vscode`（信頼済み、制限モード）に合格しました。

| ホスト | Python | Node.js | VS Code |
|---|---|---|---|
| macOS 27.2.1 arm64 | 3.12.14 | 26.13.1 | 1.151.0 |
| Ubuntu 24.04.5 arm64、Xvfb を使った一時コンテナ | 3.12.3 | 24.11.1 | 1.90.0 |

[T12 と T37 のデスクトップ試験](docs/acceptance.ja.md#t12-と-t37-の再現手順)はダイアログに自動応答し、実際のエディターとプロセスグループを使います。保存前後のソースのハッシュ、繰り返し解析した結果のツリー表示の区別、ソースの並べ替え、同じトップのシミュレーション2件の同時実行、停止までのログの参照を確認します。

Ubuntu の別プロファイルでは、試験用の実行ファイルを使い、実際のダイアログにキーボードとマウスで入力しました。プレビューの取消では出力が作られず、**ディスク上の内容で実行** では未保存の編集が残りました。**保存して再確認** では2回目の確認が必要で、前回の出力のハッシュは変わりませんでした。どちらの設計も4インスタンスでした。**実行を停止…** で2件目の出力先に絞り込むと、そのシミュレーションだけが停止しました。停止までのログを開け、1件目は選んだソース順で終了しました。フォーマルでは深さ1を拒否し、深さ3で Native と InFormal のレポートが別々に開きました。U0 は manifest を開き、入力2ファイルに変更はありませんでした。

これらの試験はローカルの拡張機能ホストで行いました。前述の実際の CLI による試験は macOS で実施しました。Linux 用の実際のツール、Remote SSH、Windows 11 の WSL2 での V1 実行は未確認です。保存済みファイルの読取とツールの起動を分けてください。

### シミュレーターの記録とカバレッジの照合（T14・T38）

2026-12-17、`2331b1d` からの作業ツリーで macOS 27.2.1 arm64、Python 3.12.14 と 3.14.7、Node.js 26.13.1 を使い、`./check.sh`（Python 125件、TypeScript 45件、翻訳検査）が通りました。Python 3.12.14 と VS Code 1.151.0 でデスクトップの両モードが通りました。

kirimasim 0.6.2 のローカルビルド `00e538d1f030`（[#280](https://github.com/kurochan001/kirimasim/issues/280)）で [check-v1.py](scripts/check-v1.py) が記録されたハッシュを照合し、改行を1つ追加した計測ファイルを除外して、実行概要を保持しました。[check-unr.py](scripts/check-unr.py) では変更したファイルを起動前に拒否し、原本の復元後に kirimasim-unr 0.1.0.dev0（`ac8f5778`）で HIT 1件、MISS 1件、NOT_RUN 2件を確認しました。ハッシュのない旧版の結果も開けます。対応関係は未確認と表示します。

### カバレッジの位置（T14・T18・T31）

2026-12-17、`b5650c1` からの作業ツリーで同じ macOS 環境の検査（Python 126件、TypeScript 46件、翻訳検査、VS Code の両モード）が通りました。kirimasim `00e538d1f030` で [check-v1.py](scripts/check-v1.py) を実行し、最初のエラーがマクロ呼び出しの位置にあり、同じ行のコード計測2点が UTF-8 のバイト単位で17列目と24列目にあることを確認しました。[#279](https://github.com/kurochan001/kirimasim/issues/279) に従い、ファイル番号0は有効、行・列の0は不明とします。デスクトップ試験では両方の列番号が不明なら来歴が未確認のままであることを確認しました。

## 境界と将来の作業

- 初期版では既存レポートの閲覧に集中します。サービス起動時にシミュレーション、フォーマル検証、UNR 解析を実行しません。
- V1 から実行、階層、bin・コードカバレッジ、回帰へ広げます。本体 P8 M1 の静的照会と P12 の行・分岐が使える版は、[参照した版](docs/interfaces.ja.md#1-参照した版) で確認してください。U0 の scan 用実行と波形・コード計測用実行を分けます。
- P13 は Surfer 連携、P14 は統合デバッグの提案です。このリポジトリの V0 と本体 P14 の M0 は別作業です。P14 にある設計 DB や Python サービスが既に存在するとは仮定しません。
- 非公開 RTL、ユーザーの絶対パス、認証情報、実案件のログや波形はテストデータに入れません。ライセンスは kirimasim と同じ `Apache-2.0 WITH LLVM-exception` です。依存を取り込む前に、このライセンスと両立するか確認します。開発用パッケージは [README](README.ja.md#ライセンス) に記載しています。拡張機能のパッケージ配布は別途検討します。
- 資料はすべて英語版（`X.md`）と日本語版（`X.ja.md`）を置き、英語版を正本とします。両方を同じコミットで直し、用語は[用語集](docs/glossary.ja.md)に合わせます。`tests/test_examples.py` は、入出力仕様の IPC-01 の通信例が両方の版で同じであることを検査します。
