# kirimasim-vscode

[English](README.md)

[開発の状況](#開発の状況) · [最初の利用場面](#最初の利用場面) · [同梱の例で確認できること](#同梱の例で確認できること) · [固定データを検査する](#固定データを検査する) · [ビルドと試験](#ビルドと試験) · [V0 の使い方](#v0-の使い方) · [資料](#資料) · [kirimasim シリーズ](#kirimasim-シリーズ) · [要求・動作仕様書](docs/spec.ja.md) · [入出力仕様](docs/interfaces.ja.md) · [受け入れ試験](docs/acceptance.ja.md) · [用語集](docs/glossary.ja.md) · [FAQ](docs/faq.ja.md)

[![仕様は 0.2 の案](https://img.shields.io/badge/spec-0.2%20draft-875400)](docs/spec.ja.md)
[![拡張機能は V0 を実装中](https://img.shields.io/badge/extension-V0%20in%20progress-875400)](#開発の状況)
[![VS Code 1.90 以降のデスクトップ版が対象](https://img.shields.io/badge/VS%20Code-1.90%2B%20desktop-007ACC)](docs/spec.ja.md#1-目的と設計判断)
[![TypeScript 5.9](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)](#ビルドと試験)
[![Python 3.12 以降](https://img.shields.io/badge/Python-3.12%2B-326487?logo=python&logoColor=white)](#固定データを検査する)
[![対象は Linux・macOS・WSL2](https://img.shields.io/badge/target-Linux%20%2F%20macOS%20%2F%20WSL2-40556B)](docs/spec.ja.md#1-目的と設計判断)
[![ライセンス：Apache-2.0 WITH LLVM-exception](https://img.shields.io/badge/license-Apache--2.0%20WITH%20LLVM--exception-blue)](LICENSE)

kirimasim-vscode は、kirimasim シリーズの検証結果を VS Code で調べる拡張機能の設計資料と、実装中の V0・V1 の機能を収めています。たとえば、未達の cover を選び、その RTL を開き、到達する入力列が既に見つかっているか確認する一連の操作を目指します。

シミュレーション、フォーマル検証、UNR の結果を、同じ設計のものだと確かめられた範囲でだけ並べます。足りない来歴や証拠を推測で補わず、未決着の結果を証明済みとは表示しません。保存済みの結果は読み取り専用です。確認して開始した CLI は実行ごとに新規ディレクトリに出力します。[シミュレータ本体の kirimasim](https://github.com/kurochan001/kirimasim) · [要求・動作仕様書](docs/spec.ja.md)

言葉の意味は[用語集](docs/glossary.ja.md)に、よくある疑問への答えは [FAQ](docs/faq.ja.md) にあります。

![同梱の例を開いた Kirimasim のビューを表示した VS Code。Runs ビューには report.json（フォーマル、fsm、INCONCLUSIVE）、idle-result.json（シミュレーション、finish 40 ns）、scan（UNR の scan、終了値 0）が並ぶ。Formal ビューには assert がなく、cp_10 はサンプル2で COVERED、cp_11 は深さ3まで NOT_REACHED。Coverage / UNR ビューでは tb.dut.cp_10 と tb.dut.cp_11 がともに試行4・成功0で、scan の測定点 state_10 と state_11 は MISS、到達性 NOT_RUN。エディターには cp_10 の読み取り専用の詳細があり、種類 cover、判定 COVERED、サンプル2と、en、hi、lo のサンプル0〜2を表にした trace を示す。](docs/images/v0-formal.ja.png)

*macOS の VS Code 1.150（日本語の表示言語）で、[同梱の例](docs/example)を開き、V0 をソースから動かした画面です。操作は [V0 の使い方](#v0-の使い方)にあります。*

## 開発の状況

**仕様案 0.2 · 2026年12月14日**　実装中の [V0 をソースから試せます](#ビルドと試験)。TypeScript の拡張機能と Python の読取サービスで、同梱のシミュレーション、フォーマル、UNR の例を開けます。Marketplace への掲載や VSIX の配布はまだ行っていません。統合試験は macOS と Ubuntu のデスクトップ版 VS Code で通っています。macOS から Ubuntu への Remote SSH でも複数ルートの試験が通りました。WSL2 は未試験です。試験の範囲は[開発引き継ぎ](HANDOFF.ja.md#進捗)にあります。

| 段階 | 内容 | 状態 |
| --- | --- | --- |
| V0 | 保存済みのシミュレーション結果と cover 文、フォーマル2方式、UNR U0 の閲覧と比較。検証器は起動しない | 実装中。ソースから同梱の例を試せます |
| V1 | 実行と停止、`inspect` による階層、行・分岐を含むカバレッジ、保存された回帰結果 | [設計階層](#保存した設計階層を表示するv1)、[カバレッジ](#カバレッジを表示するv1)、[回帰結果](#保存した回帰結果を表示するv1)の表示と[確認付きの設計解析・シミュレーション・停止](#kirimasim-を実行するv1)、[フォーマル検証2方式](#フォーマル検証を実行するv1)、[U0 scan](#unr-計画をスキャンするv1)に対応。[実行記録とログ](#実行記録を確認するv1)も参照可能 |
| V2 | 本体 P13 による Surfer との波形連携 | 未着手 |
| V3 | 本体 P14 に基づく回路図と、RTL・波形との対応 | 未着手 |
| V4 | 一時停止した実行の値と時系列の追跡、UNR の証明の表示 | 未着手 |

![左から右へ5つの段階。実装中の V0 は、保存済みのシミュレーション、フォーマル、UNR U0 の結果を閲覧・比較し、新しい前提は要らない（検証器、Surfer、回路図は不要）。V1 は実行と階層、行・分岐カバレッジ、回帰結果を扱い、各 CLI の対応版、P8 M1、P12 が前提。V2 は信号と時刻を Surfer に渡し、本体の P13 が前提。V3 は選択した信号の RTL・回路図・波形を対応させ、P14 M0 の計測と M1〜M3 の契約が前提。V4 は一時停止した値を時系列で追い、P9 と P14 M4〜M5、証明の表示には UNR U2 が前提。V0〜V4 はこのリポジトリの案で、P14 の M0〜M5 は本体の別の計画。](docs/diagrams/roadmap.ja.svg)

完了条件は[仕様書第7節](docs/spec.ja.md#7-実装順と完了条件)にあります。V0〜V4 はこのリポジトリの段階の案で、本体 P14 の M0〜M5 とは別の計画です。

## 最初の利用場面

1. シミュレーション、フォーマル検証、UNR の保存済み結果を選びます。
2. シミュレーションの未達点と、検証器が見つけた到達例を並べます。
3. 記録されていれば、元のソース座標を確認します。V0 の入力にはソース表がないため、**ソースへ移動** では RTL を開けない理由を表示します。

その後、実行・停止、階層とカバレッジ、回帰結果、Surfer による波形表示、回路図とソースの連動へ広げます。コマンドラインからの検証は引き続き単独で実行できます。

## 同梱の例で確認できること

[シミュレーション](docs/example/runs/example/idle-result.json)では `cp_10` は4試行で成功0回です。[UNR の scan](docs/example/scan/report.json) はこの点を「未達・到達性は未検査」と記録します。一方、入力を自由にした[フォーマル例](docs/example/report.json)ではサンプル2で到達します。もう一つの `cp_11` は深さ3で到達例がなく、全体は未決着です。

![UNR の例題 fsm.sv の状態 {hi,lo}。2つのレジスタの初期値は0。en=1 のとき 00 から 01、01 から 10、10 から 00 へ進み、11 からは 00 へ移る。en=0 のときはどの状態もとどまる。11 に入る遷移はない。cp_10（状態 10）の到達例は en=1 を2回与え、サンプル2で 10 に達する。+idle のシミュレーションは en を0のままにするので、cp_10 と cp_11 はともに試行4回・成功0回。en を自由にした深さ3のフォーマル検証は cp_10 をサンプル2で COVERED、cp_11 を NOT_REACHED とし、全体は INCONCLUSIVE。UNR の scan は2点とも MISS / NOT_RUN と記録する。どの結果にも非有界の証明はないので、拡張機能は cp_11 を未決着と表示し、UNREACHABLE とは表示しない。](docs/diagrams/fsm-example.ja.svg)

| 測定点 | シミュレーション | 深さ3のフォーマル | UNR の scan |
| --- | --- | --- | --- |
| `tb.dut.cp_10` | 成功0、試行4 | `COVERED`、サンプル2 | `MISS / NOT_RUN` |
| `tb.dut.cp_11` | 成功0、試行4 | `NOT_REACHED` | `MISS / NOT_RUN` |

[受け入れ試験](docs/acceptance.ja.md)には、この3つを並べたときの表示と、同じ設計だと確認できない場合の扱いを記載しています。

次に、`idle`、`scan` と一緒に [drive](docs/example/runs/example/drive-result.json) を開きます。両方のシミュレーションで `tb.dut.cp_10`、scan で `state_10` を選びます。2つのシミュレーションは同じ設計ですが、この scan の入力は `idle` だけです。比較画面には対応を確認できた2組が表示され、`drive` と `scan` の組は不一致になります。

## 固定データを検査する

Python 3.12 以降の標準ライブラリだけで動きます。VS Code、kirimasim、検証器は要りません。リポジトリの直下で実行します。

```bash
python3 tests/test_examples.py
```

UNR の完了記録のハッシュ、シミュレーション結果と scan の整合、フォーマル例の到達例、[入出力仕様](docs/interfaces.ja.md)の通信例を検査します。通信例が日本語版と英語版で同じであることと、各[図](docs/diagrams/README.ja.md)に両方の言語版があり、`viewBox` が同じで、代替テキストが説明文と一致することも確かめます。2026年12月14日に、macOS（arm64）の Python 3.12.14 と 3.14.7 で全件の成功を確認しました。

UNR の固定データは生のバイト列のハッシュを持つので、改行は LF のまま保ち、整形し直さないでください。

## ビルドと試験

拡張機能はデスクトップ版の VS Code 1.90 以降を対象とします。読取サービスには Python 3.12 以降が必要です。ビルドには npm と Node.js 21 以降が必要です。`npm test` が `node --test` にグロブのパターンを渡すためです。リポジトリのルートで次を実行します。

```bash
npm ci                 # 開発用パッケージを入れる
./check.sh             # 読取サービス、固定データ、拡張機能の順に検査する
npm run test:vscode    # VS Code が必要な試験を、信頼した状態と制限モードで実行する
```

| コマンド | 内容 | 必要なもの |
| --- | --- | --- |
| `npm ci` | [ライセンス](#ライセンス)の節に挙げた開発用パッケージを入れる | Node.js と npm |
| `./check.sh` | 固定データ、読取器、通信の Python の試験を実行し、`node_modules` があれば続けて `npm test` を実行する。インタープリターは `PYTHON` で選ぶ | Python 3.12 以降 |
| `npm test` | TypeScript をコンパイルし、クライアントと比較を試験し、すべてのメッセージに日本語訳があることを検査する | `npm ci` |
| `npm run test:vscode` | インストール済みの VS Code を新しいプロファイルで起動し、`docs/example` の一時コピー2つを2つのワークスペースフォルダーとして開き、[統合試験](test/vscode/suite.ts)を信頼した状態と制限モードで実行する。VS Code のダウンロードはしない | VS Code。通常の場所にない場合は `VSCODE_BINARY` を設定する |
| [CI](.github/workflows/ci.yml) | push のたびに、Ubuntu 24.04 と macOS 26、Python 3.12 と 3.14 で `check.sh` を実行する。VS Code の中で動かす試験は実行しない | — |

拡張機能を試すには、リポジトリを VS Code で開いて **Run Extension**（F5）を起動します。開発用のウィンドウで `docs/example` が開くので、**Kirimasim: 結果を開く…** で `report.json`、`runs/example/idle-result.json`、フォルダー `scan` を読めます。読取サービスは単独でも使えます。標準入力に1行1件の JSON の要求を渡します。

```bash
printf '%s\n' '{"v":1,"id":"q1","method":"results.open","params":{"path":"report.json"}}' \
  | python3 -I -B service/main.py --root docs/example
```

2026年12月17日、macOS 27.2.1（arm64、VS Code 1.151.0）と Ubuntu 24.04（arm64、Xvfb 上の VS Code 1.90.0）で統合試験が通りました。CI では VS Code の外で動く試験を実行しています。詳しい環境、性能測定、任意の V1 連携試験は[開発引き継ぎ](HANDOFF.ja.md#進捗)にあります。

**不具合を報告するとき**　[同梱の例](docs/example)や自作のダミーデータで再現し、手順、期待した結果と実際の結果、OS とツールのバージョンをお知らせください。画面やログを共有する前に、パス、引数、設計名が写っていないか確認してください。公開の Issue やプルリクエストには、非公開の RTL、認証情報、実案件の波形や結果ファイルを添付しないでください。

V0 のコードの置き場所を、次の図と表に示します。

![VS Code のウィンドウには、Runs、Formal、Coverage / UNR、比較の4つのツリー表示、trace をサンプルの表で示す読み取り専用の詳細タブ、コマンドと設定がある。拡張機能ホストで動く src/ の TypeScript は、コマンド、信頼の確認、ファイルの監視、RUN-05 を受け持つ extension.ts、ツリーの項目、詳細、trace の表を作る views.ts、details.ts、format.ts、UI-09 の compare.ts と names.ts、ルートごとの開いた実行を持つ runs.ts、信頼したルートごとに必要なときにサービスを1つ起動する services.ts、IPC-01 の接続を受け持つ client.ts、framing.ts、generation.ts。接続は待受ポートを使わず、標準入出力で1行1件の JSON を、フォルダーを --root にした python3 -I -B service/main.py とやり取りする。Python 3.12 標準ライブラリの読取サービスでは、main.py が古い Python を拒否し、server.py、runs.py、errors.py が hello、results の各メソッド、上限、カーソルを扱い、strictjson.py と check.py が JSON を厳密に読み、読取器の formal.py、simulation.py、unr.py が概要、ビュー、項目の詳細を返し、paths.py がすべての読み込みをルートの中に限って外へのリンクを拒む。ワークスペースフォルダーの結果ファイルは読むだけ。](docs/diagrams/v0-code-map.ja.svg)

| パス | 内容 |
| --- | --- |
| [`service/`](service) | 読取サービス。厳密な JSON、ルート内に限った参照、フォーマル・シミュレーション・UNR の読み取り、IPC-01 |
| [`src/`](src) | 拡張機能。サービスのクライアント、Runs・Formal・Coverage / UNR・比較のビュー、詳細、UI-09 の比較 |
| [`tests/`](tests) | 固定データ、読み取り、通信の Python の試験 |
| [`test/`](test) | クライアントと比較の TypeScript の試験と、VS Code の中で動く試験 |
| [`l10n/`](l10n)、`package.nls*.json` | メッセージと拡張機能の登録項目の日本語訳 |
| [`scripts/`](scripts) | `npm test` が実行する翻訳の検査 |
| [`check.sh`](check.sh)、[`.github/workflows/`](.github/workflows) | push の前に実行する検査と CI |
| [`docs/`](docs) | 資料、[図](docs/diagrams/README.ja.md)、[`docs/images/`](docs/images) の画面写真、[同梱の例](docs/example) |
| [`media/`](media) | アクティビティバーのアイコン（仮） |

## V0 の使い方

V0 はファイルを読むだけです。**Kirimasim: 結果を開く…** で結果を開くと、ほかのコマンドはそれで加わった実行に働きます。制限モードでは、結果を読むコマンドは何も起動せず、その理由を表示します。

| コマンド | 内容 |
| --- | --- |
| 結果を開く… | フォーマルの `report.json`、`kirimasim --result` のシミュレーション結果、カバレッジのファイル、`kirimasim-unr scan` の実行ディレクトリかその `manifest.json` を読み、Runs に加える |
| 計画と照合してフォーマル結果を開く… | 同じワークスペースフォルダーから [report.json](docs/example/report.json)、[formal-plan.json](docs/example/formal-plan.json) の順に選ぶ。Runs と詳細に、元の判定とともに対象・仮定の不足や余分な項目を表示する |
| 結果を比較… | 同じワークスペースフォルダーにある2つ以上の実行の同じ点を、対応の根拠と一緒に並べる（UI-09） |
| 比較を解除 | 比較を解除する。実行はそのまま残る |
| 結果を閉じる | 選んだ実行をサービスで解放する。ファイルは消さず、比較はその実行を含む場合だけ解除する |
| 結果を開き直す | 変更あり、接続切れ、隔離の実行を新しい `runId` で読み直す |
| 詳細を表示 | 項目の詳細を読み取り専用のテキストで開く。`trace` はサンプルの表で示す |
| ソースへ移動 | 位置を決められるときだけソースを開く。V0 の入力にはソース表がないので、開けない理由を示す |
| 絞り込み… | Formal は判定で絞る。Coverage / UNR は種類を選び、インスタンスの完全なパス（例：`tb.dut`）を入力する。空欄で全インスタンスを表示する。表示数、該当数、総数を併記する |
| テキストとして開く | 元のファイルを開くか、実行ディレクトリをエクスプローラーで示す |
| ログを表示 | Kirimasim のログを表示する。記録するのはコードと出来事で、パラメーターや生のエラー文は含まない |

詳細を表示、ソースへ移動、結果を開き直す、テキストとして開く、Coverage / UNR の絞り込みは、ビューの項目に対して働きます。そのため、コマンドパレットには出ず、ビューのメニューに出ます。

| 設定 | 既定値 | 意味 |
| --- | --- | --- |
| `kirimasim.pythonPath` | 空 | 読取サービスを動かす Python 3.12 以降。空なら `PATH` の `python3`。制限モードでは無視する |
| `kirimasim.requestTimeoutSeconds` | 30 | 各応答を待つ時間。1〜600 秒。期限を過ぎた要求は `TIMEOUT` として解放する |
| `kirimasim.pageSize` | 100 | 1ページで読む項目数。1〜500 |
| `kirimasim.maxFileMegabytes` | 64 | 読む結果ファイルの上限。1〜4096 MiB。超えるファイルは `LIMIT_EXCEEDED` になる |

同梱の例のシミュレーション結果、UNR の scan、フォーマルのレポートを比較すると、次の表示になります。シミュレーションと scan は同じ行に並びます。UNR の manifest が両方の入力ファイルの SHA-256 を記録しているからです。フォーマルのレポートには設計のハッシュがないので、それを含む組は来歴未確認として別に置き、足りない根拠を挙げ、件数は合算しません。

![比較ビューと、scan の測定点 state_10 の詳細。「同じ行：根拠がそろう」の下で、tb.dut.cp_10 がシミュレーション結果（試行4・成功0）と scan の state_10（MISS、到達性 NOT_RUN）をまとめる。根拠は、種類、完全階層名、位置（12行3列）が同じことと、結果ファイルとカバレッジファイルの SHA-256 が UNR の manifest と一致すること。「来歴未確認：件数は統合しない」の下では、シミュレーションと scan がそれぞれ report.json の cp_10（サンプル2で COVERED）と組になる。各組の足りない根拠は、フォーマルのレポートにある DUT のハッシュ、フォーマルのトップ fsm がどのインスタンスかの記録、両側の初期値と仮定、フォーマルのサンプルとシミュレーション時刻の対応。不一致の組はない。エディターには state_10 の詳細として、カウンター、位置、出典、来歴のハッシュを示す。](docs/images/v0-comparison.ja.png)

開いた実行が「開いている」「変更あり」「接続切れ」「隔離」の間をどう移るかは、[仕様書の5節](docs/spec.ja.md#5-実行と保存)に図があります。

## kirimasim を実行する（V1）

信頼済みのワークスペースで、拡張ホスト上の信頼できる kirimasim を使います。このホストのユーザー設定 `kirimasim.executablePath` に絶対パスを指定してください。空なら `PATH` 内の絶対パスのディレクトリを検索します。kirimasim 0.6.2 で確認しました。保存済みファイルを開くときは CLI は不要です。

1. 静的な階層を調べるには **Kirimasim: 設計を解析…**、4 値シミュレーションには **Kirimasim: シミュレーションを実行…** を選びます。同じワークスペースフォルダーにあるリンクを経由しない通常の `.sv`・`.v` ファイルを1つ以上選び、読み込み順と単純識別子のトップモジュール名を指定します。[design.sv](test/fixtures/design.sv) ならトップは `demo` です。
2. シミュレーションではカバレッジを収集します。行・分岐カバレッジと VCD も取得する設定では、[U0 scan が受け付けない引数](docs/interfaces.ja.md#3-cli-起動の仕様案)が入ります。
3. ホスト、作業ディレクトリ、実行ファイル、トップ、ソース、引数、制限時間、新規出力先を確認します。未保存の対象は **保存して再確認** または **ディスク上の内容で実行** を選べます。ダイアログを閉じると中止します。入力や実行ファイルが変わると確認は無効になります。
4. 進捗通知または **Kirimasim: 実行を停止…** から停止できます。トップ、ワークスペースフォルダー名、出力先の一部で絞り込めます。同じトップの実行が複数あれば、出力先のパス全体を確かめてから選んでください。`kirimasim.runTimeoutSeconds` の既定値は600秒（1〜86400秒）です。停止要求後はプロセスグループの終了を待ちます。接続が切れた場合は終了未確認になることがあります。自動再実行はしません。

実行ごとにワークスペースフォルダーの `runs/<id>/` を新規作成します。要求、完了記録、ログ、結果、波形は非公開で管理してください。設計解析の標準出力は `design.json` に保存します。シミュレーションでは `stdout.log` を保存し、`result.json`、`coverage.json`、`waves.vcd` が生成される場合があります。両方で `stderr.log` を保存します。ログは各8 MiB までです。選択した入力と設計解析の JSON にはファイルサイズ上限が適用されます。CLI はホストの利用者権限で動きます。信頼できる設計とツールだけを実行してください。

終了コードが非ゼロでも結果を開けます。自動で **Runs** に追加する前に、読取サービスが完了時のパス、ファイルの種別、SHA-256 を照合します。シミュレーションでは引数の順序と内容もプレビューと一致する必要があります。入力に相違があれば実行記録とログを確認してください。結果を閉じても他の実行は停止しません。

シミュレーターが最初のエラーを報告したら、**Runs** で結果を展開します。ファイルのアイコンが付いた **最初のエラー** を選ぶと、照合済みの入力を読み取り専用のプレビューで開きます。Runs には元のバイト単位の列番号が残ります。行だけが確かなら行頭に移動します。メッセージがあり、列まで確認できた `error` と `fatal` は、プレビューの診断として **問題** にも表示します。

`result.json`、`request.json`、`completion.json` は元の実行ディレクトリにまとめて保管してください。変更や未保存の編集があると、プレビューとその診断は無効になります。古い結果や選択した入力以外の位置では、報告された座標を表示します。

## 実行記録を確認する（V1）

通知の **実行記録を見る** を選ぶか、**結果を開く…** で `runs/<id>/`、その中の `request.json` または `completion.json` を開きます。**Runs** で対象を展開すると、入力元、プロセスの状態、停止理由、記録された終了コードを確認できます。同名の結果を見分けられるよう、ツリーには実行ディレクトリ名の先頭12文字を添えます。ツールチップにはワークスペースフォルダーからの相対パス全体を表示します。結果を選ぶと、パスと SHA-256 を照合してから保存済みの設計、シミュレーション結果、フォーマルレポートまたは UNR scan を開きます。記録を開いてもツールの起動や停止は行いません。

実行直後に自動で開いた結果には実測したプロセスの終了コード、実行記録から開いた結果には保存された終了コードを表示します。**終了コード不一致** は、その値がシミュレーション結果、scan の manifest、またはフォーマルの判定から期待される値と異なることを示します。ログと診断を確認してください。元の判定はそのまま表示します。

結果ファイルを元に戻しても、遅れて届く変更通知で **最初のエラー** からの移動が無効になり、診断が消えることがあります。書き込みが終わったら、**Runs** の実行記録からもう一度結果を選んで照合し直してください。

切断後の **終了未確認** は、読取サービスがプロセスの終了を確認できない状態です。後から完了記録が届いたら **結果を開き直す** を選んでください。元のディレクトリ名を維持し、両方の記録を一緒に保管してください。

ログを選ぶと読み取り専用のエディターで開きます。出力の打ち切りやログのハッシュがない場合は冒頭に表示します。よく使われる形式の認証情報は表示時に伏せますが、機密情報が残る場合があります。ディスク上の原文も変わりません。ファイルと表示内容の両方を非公開で管理してください。

## フォーマル検証を実行する（V1）

信頼済みのワークスペースで **Kirimasim: フォーマル検証を実行…** を選びます。単独で検証できる DUT 1ファイルを選び、トップと深さ（2〜256サンプル、0始まり）を入力し、検証器を1つ選びます。もう一方の方式も調べる場合は別に実行し、出力と証拠を分けます。実行のたびに確認が必要です。ホストのユーザー設定に信頼できる絶対パスを指定してください。空なら `PATH` 内の絶対パスのディレクトリを検索します。

| 検証器 | 設定 | 実行ファイル | 証拠 |
|---|---|---|---|
| Native | `kirimasim.formalNativePath` | `kirimasim-formal-native` | レポートの `trace` にある信号値 |
| InFormal | `kirimasim.formalPath` | `kirimasim-formal` と同じディレクトリの `informal` | 検証器の `work/` 以下の VCD |

[gate.sv](test/fixtures/unr/gate.sv) をトップ `gate`、深さ3で試せます。入力を自由にすると両方の cover に到達できます。この到達例があっても、シミュレーションの実測値は変えません。検証器が `runs/<id>/native/` または `runs/<id>/informal/` を作ります。DUT のコピーを含む場合があるので、ディレクトリ全体を非公開で管理してください。

検証器が反例や未決着の判定を返した場合も、入力条件と一致する `report.json` は開きます。プロセスの終了コード、全体の判定、各プロパティを別々に確認してください。レポートがなければ実行の `stderr.log` を確認してください。対象一覧は **計画と照合してフォーマル結果を開く…** で別途照合できます。

## UNR 計画をスキャンする（V1）

**Kirimasim: UNR 計画をスキャン（U0）…** は、信頼済みのワークスペースに保存した `kirimasim-unr.plan/1` を受け付けます。拡張ホストの `kirimasim.unrPath` に信頼できる `kirimasim-unr` の絶対パスを指定してください。空なら `PATH` 内の絶対パスのディレクトリを検索します。新しいスキャナーが別のオプションに対応していても、拡張機能は [U0 の入力仕様](docs/interfaces.ja.md#3-cli-起動の仕様案)に従います。

試すには、試験用ワークスペースのルートから見て `test/fixtures/unr/` に[サンプルファイル](test/fixtures/unr)をコピーし、そのルートを VS Code で開きます。

1. `gate.sv`、`tb.sv` の順に選び、トップを `tb`、計測内容を1つ目の選択肢にしてシミュレーションを実行します。波形やコードカバレッジの計測には別の実行を使います。
2. コピーした `plan.json` の出力パス2か所にある `example` を、シミュレーションで `runs/` の下に新規作成したディレクトリ名に置き換えます。計画を保存し、**UNR 計画をスキャン（U0）…** で選択します。
3. 実行ファイル、ソース順、計画、シミュレーション結果、カバレッジファイルを確認します。結果やカバレッジに未保存の編集がある場合、ディスク上の内容だけを使えます。確認対象は保存済みの計画が指定する入力です。
4. スキャナーが `runs/<id>/scan/` を作ります。この例では `cp_disabled` が HIT、`cp_enabled` が MISS になり、どちらも判定は `NOT_RUN` です。スキャンは観測結果を分類し、到達可能性は判定しません。

入力が変わると確認は無効になります。manifest に記録された入力が違う場合は警告し、自動では開きません。ソースのハッシュはスキャン時点のファイルのものです。シミュレーション時の RTL の内容は保証できません。

## 保存した設計階層を表示する（V1）

**Kirimasim: 結果を開く…** で [design.json](docs/example/design.json) を開きます。**設計** ビューで `demo` を展開して `\child.0` を選ぶと、ポートの宣言範囲、インターフェースの接続先、パラメーターが表示されます。`single` は1ビットのベクター、`scalar` はスカラーです。`MASK` には `10xz` の4ビットすべてが残ります。`h` を選ぶと、インデックス1に空ポートがあります。

この例は kirimasim 0.6.2 で `kirimasim inspect --top=demo test/fixtures/design.sv --depth=all --format=json` を実行して作りました。保存した JSON を開いても CLI は起動しません。ソースのハッシュが含まれないため、定義位置は文字だけで示します。静的な設計情報は検証結果の比較対象から外します。

定義を開くには、[design.sv](test/fixtures/design.sv) を選び、トップを `demo` として **設計を解析…** を実行します。**設計** ビューで `\child.0` を右クリックし、**ソースへ移動** を選んでください。解析した入力の5行目が読み取り専用タブで開きます。実行記録2ファイルを残しておけば、生成した `runs/<id>/design.json` を開き直した後でも移動できます。

拡張機能は入力のパス全体と SHA-256 を照合します。入力の変更や未保存の編集があるとプレビューは無効になります。編集を取り消したら、もう一度 **ソースへ移動** を選んでください。ディスク上で変更した場合は、元のファイルを復元して結果を開き直すか、変更後の設計を再度解析してください。入力に記録されていない include ファイル内の定義や、照合情報のない旧版の結果では、位置だけを文字で表示します。

## カバレッジを表示する（V1）

「結果を開く」で [coverage.json](docs/example/coverage.json) を開きます。**Coverage / UNR** で **機能カバレッジの bin** を展開すると、`value` の2個の bin それぞれのヒット数としきい値2を比較できます。default bin のヒット数は表示し、達成率からは除きます。`unused` には通常の bin がありません。**コードカバレッジ** で種別を `branch`、インスタンスを `coverage_demo` に絞ると、24行目の分岐の両側を確認できます。false 側の実行回数は0です。6行目の連続代入は未計測です。

`functional-1` の bin と `code-1` の行・分岐に対応しています。「結果を比較」ではカバレッジのうち cover 文だけを使います。シミュレーション結果から開くと、中断などで実行が途中で終わったかどうかも分かります。カバレッジ単体からは判定できません。

シミュレーション結果を開くと、各カバレッジファイルの SHA-256 がシミュレーターの記録と一致するかを **Runs** で確認できます。不一致やハッシュの形式不備があると、該当する計測値を非表示にし、U0 スキャンの起動を止めます。改行も含めて元のファイルを復元し、**Runs** で **結果を開き直す** を選んでください。`files.coverage_sha256` がない旧版の結果は、対応関係が未確認と表示した上で読み込みます。

## 保存した回帰結果を表示する（V1）

「結果を開く」で[回帰テストのディレクトリ](docs/example/regression)、その中の `regression.json`、`results.jsonl` のいずれかを選びます。**回帰テスト** ビューで **テスト** を展開します。例の `wrap` は seed 23 で既知の失敗となり、診断のための再実行で成功しました。両方の試行が残ります。**Runs** で計画のダイジェスト、選択範囲、読み込んだ試行数を確認できます。「完了」は実行が終わったことを示します。計画全体の合否は推定しません。

「試行ログをプレビュー」は選択した試行の `output.log` の先頭 96 KiB までを読み取り専用タブで表示します。回帰テストの実行ディレクトリ内で試行ごとに異なるディレクトリにある、サイズ上限内の通常ファイルが対象です。シンボリックリンクはたどりません。プレビューの冒頭で `results.jsonl` の行番号を確認できます。回帰テストの記録にはログのハッシュがないため、実行時の内容と一致するかは確認できません。同梱の試験用データにはログを含めていません。

ログを編集したり差し替えたりすると、そのログのプレビューだけが失効します。編集を保存するか取り消してから、もう一度「試行ログをプレビュー」を選ぶと、ディスク上の内容を確認できます。回帰テストの入力2ファイルのどちらかが変わったときは、回帰テスト結果を開き直してください。よく使われる形式の認証情報は表示時に伏せますが、ほかの機密情報が残る場合があります。記録されたコマンドは表示専用です。

## 資料

資料はすべて英語版と日本語版があります。英語版が正本で、食い違ったときは英語版に従います。

| 資料 | 読みどころ |
| --- | --- |
| [要求・動作仕様書](docs/spec.ja.md) | 利用場面、画面、コマンド、構成、開発順 |
| [入出力・連携仕様](docs/interfaces.ja.md) | 参照した版、JSON の読み方、Python サービスとの通信、信号と時刻の対応 |
| [受け入れ試験](docs/acceptance.ja.md) | FSM の例、正常系と異常系、WSL・SSH での試験 |
| [用語集](docs/glossary.ja.md) | 段階、VS Code、通信、来歴、シミュレーション、フォーマル検証、UNR、回帰テストの言葉 |
| [FAQ](docs/faq.ja.md) | 判定の読み方、入力ファイル、環境と安全、開発への参加 |
| [図](docs/diagrams/README.ja.md) | 資料で使う SVG の図の一覧と、保守のしかた |
| [開発引き継ぎ](HANDOFF.ja.md) | 最初に実装する範囲と完了条件、V0 の進捗と試験の状況 |

## kirimasim シリーズ

このリポジトリは kirimasim シリーズの一つとして、VS Code 側の拡張案を定めます。本体の承認状態や各検証器の出力仕様は変えません。

![左のリポジトリが中央のファイルを書き、右の拡張機能がそれを読む。kirimasim からは V0 で kirimasim.result/1 と kirimasim.coverage/1、V1 で inspect の kirimasim.introspect/1 を読む。kirimasim-formal からは VCD の証拠付きの kirimasim-formal/1、kirimasim-formal-native からはインラインの trace 付きの kirimasim-formal/1 を、どちらも V0 で読む。2つの検証器の結果の形式は kirimasim-formal-tests が定める。kirimasim-unr からは V0 で scan の実行ディレクトリ（manifest.json と3ファイル）を読む。kirimasim-regress からは V1 で regression.json と results.jsonl を読む。Surfer には V2 で P13 の WCP クライアントからつなぐ。拡張機能はこれらのファイルを読むだけで、書き換えない。](docs/diagrams/related-repositories.ja.svg)

| リポジトリ | この拡張機能との関係 |
| --- | --- |
| [kirimasim](https://github.com/kurochan001/kirimasim) | SystemVerilog シミュレータ本体です。V0 で結果ファイル（`--result`）とカバレッジ（`--coverage`）を読み、V1 から `inspect` と実行を扱います |
| [kirimasim-formal](https://github.com/kurochan001/kirimasim-formal) | InFormal のフォークです。判定と、VCD の到達例・反例を読みます |
| [kirimasim-formal-native](https://github.com/kurochan001/kirimasim-formal-native) | slang と Z3 による独自の検証器です。判定と、レポート内の `trace` を読みます |
| [kirimasim-formal-tests](https://github.com/kurochan001/kirimasim-formal-tests) | 2つの検証器に共通の仕様と試験です。フォーマルの結果の形式はこれに従います |
| [kirimasim-unr](https://github.com/kurochan001/kirimasim-unr) | 未達のカバレッジ点を分類するツールです。V0 で U0 の `scan` の出力を読みます |
| [kirimasim-regress](https://github.com/kurochan001/kirimasim-regress) | 回帰テストのツールです。V1 から保存された回帰結果を読みます |

[本体 P13 の波形連携計画](https://github.com/kurochan001/kirimasim/blob/e346357ceae6a465df6c5b267039b09a81aa8012/docs/notes/p13-waveform-viewer-plan.ja.md) と [P14 の統合デバッグ提案](https://github.com/kurochan001/kirimasim/blob/e346357ceae6a465df6c5b267039b09a81aa8012/docs/notes/p14-integrated-debug-plan.ja.md) を参照しています。各リポジトリの参照した版は[入出力仕様第1節](docs/interfaces.ja.md#1-参照した版)にあります。

## ライセンス

Apache License 2.0 with LLVM Exceptions（`Apache-2.0 WITH LLVM-exception`）です。本体 P14 の提案どおり、kirimasim と同じライセンスです。[正式な LICENSE](LICENSE)、[読み物用の写し](LICENSE.md)、[日本語参照訳](LICENSE.ja.md)を参照してください。別の表示がないファイルはこのライセンスです。

読取サービスは Python の標準ライブラリだけを使います。拡張機能が実行時に必要とする npm パッケージはありません。ビルドと試験では TypeScript 5.9（Apache-2.0）、`@types/vscode` 1.90 と `@types/node` 20（MIT）、`@types/node` が必要とする `undici-types`（MIT）を使います。
