# kirimasim-vscode

[English](README.md)

[開発の状況](#開発の状況) · [最初の利用場面](#最初の利用場面) · [同梱の例で確認できること](#同梱の例で確認できること) · [固定データを検査する](#固定データを検査する) · [ビルドと試験](#ビルドと試験) · [資料](#資料) · [kirimasim シリーズ](#kirimasim-シリーズ) · [要求・動作仕様書](docs/spec.ja.md) · [入出力仕様](docs/interfaces.ja.md) · [受け入れ試験](docs/acceptance.ja.md) · [用語集](docs/glossary.ja.md) · [FAQ](docs/faq.ja.md)

[![仕様は 0.2 の案](https://img.shields.io/badge/spec-0.2%20draft-875400)](docs/spec.ja.md)
[![拡張機能は V0 を実装中](https://img.shields.io/badge/extension-V0%20in%20progress-875400)](#開発の状況)
[![VS Code 1.90 以降のデスクトップ版が対象](https://img.shields.io/badge/VS%20Code-1.90%2B%20desktop-007ACC)](docs/spec.ja.md#1-目的と設計判断)
[![TypeScript 5.9](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)](#ビルドと試験)
[![Python 3.12 以降](https://img.shields.io/badge/Python-3.12%2B-326487?logo=python&logoColor=white)](#固定データを検査する)
[![対象は Linux・macOS・WSL2](https://img.shields.io/badge/target-Linux%20%2F%20macOS%20%2F%20WSL2-40556B)](docs/spec.ja.md#1-目的と設計判断)
[![ライセンス：Apache-2.0 WITH LLVM-exception](https://img.shields.io/badge/license-Apache--2.0%20WITH%20LLVM--exception-blue)](LICENSE)

kirimasim-vscode は、kirimasim シリーズの検証結果を VS Code で調べる拡張機能の設計資料と、実装中の V0 です。たとえば、未達の cover を選び、その RTL を開き、到達する入力列が既に見つかっているか確認する一連の操作を目指します。

シミュレーション、フォーマル検証、UNR の結果を、同じ設計のものだと確かめられた範囲でだけ並べます。足りない来歴や証拠を推測で補わず、未決着の結果を証明済みとは表示しません。結果ファイルは読むだけで、書き換えも除外の適用もしません。[シミュレータ本体の kirimasim](https://github.com/kurochan001/kirimasim) · [要求・動作仕様書](docs/spec.ja.md)

言葉の意味は[用語集](docs/glossary.ja.md)に、よくある疑問への答えは [FAQ](docs/faq.ja.md) にあります。

## 開発の状況

**仕様案 0.2 · 2026年12月14日**　実装中の [V0 をソースから試せます](#ビルドと試験)。TypeScript の拡張機能と Python の読取サービスで、同梱のシミュレーション、フォーマル、UNR の例を開けます。Marketplace への掲載や VSIX の配布はまだ行っていません。統合試験は macOS のデスクトップ版 VS Code で通っています。WSL2 と Remote SSH は未試験です。試験の範囲は[開発引き継ぎ](HANDOFF.ja.md#進捗)にあります。

| 段階 | 内容 | 状態 |
| --- | --- | --- |
| V0 | 保存済みのシミュレーション結果と cover 文、フォーマル2方式、UNR U0 の閲覧と比較。検証器は起動しない | 実装中。ソースから同梱の例を試せます |
| V1 | 実行と停止、`inspect` による階層、行・分岐を含むカバレッジ、保存された回帰結果 | 未着手 |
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

拡張機能はデスクトップ版の VS Code 1.90 以降を対象とします。読取サービスには Python 3.12 以降が必要です。ビルドには Node.js 20 以降と npm が必要です。リポジトリのルートで次を実行します。

```bash
npm ci                 # 開発用パッケージを入れる
./check.sh             # 読取サービス、固定データ、拡張機能の順に検査する
npm run test:vscode    # VS Code が必要な試験を、信頼した状態と制限モードで実行する
```

`check.sh` は Python の試験を実行し、`node_modules` があれば `npm test` も実行します。`npm test` は、TypeScript のコンパイル、クライアントと比較の試験、すべてのメッセージに日本語訳があることの検査です。インタープリターは `PYTHON` で選べます。`npm run test:vscode` は、インストール済みの VS Code を新しいプロファイルで起動し、`docs/example` の一時コピー2つを2つのワークスペースフォルダーとして開きます。VS Code が通常の場所にない場合は `VSCODE_BINARY` を設定してください。VS Code のダウンロードはしません。GitHub では、push のたびに [CI](.github/workflows/ci.yml) が Linux と macOS、Python 3.12 と 3.14 で `check.sh` を実行します。VS Code の中で動かす試験は手元で実行します。

拡張機能を試すには、リポジトリを VS Code で開いて **Run Extension**（F5）を起動します。開発用のウィンドウで `docs/example` が開くので、**Kirimasim: 結果を開く…** で `report.json`、`runs/example/idle-result.json`、フォルダー `scan` を読めます。読取サービスは単独でも使えます。標準入力に1行1件の JSON の要求を渡します。

```bash
printf '%s\n' '{"v":1,"id":"q1","method":"results.open","params":{"path":"report.json"}}' \
  | python3 -I -B service/main.py --root docs/example
```

統合試験は macOS 27.2（arm64）、Python 3.12.14 と 3.14.7、Node.js 26.13、VS Code 1.150 で成功しました。CI では VS Code の外で動く試験を実行しています。

**不具合を報告するとき**　[同梱の例](docs/example)や自作のダミーデータで再現し、手順、期待した結果と実際の結果、OS とツールのバージョンをお知らせください。画面やログを共有する前に、パス、引数、設計名が写っていないか確認してください。公開の Issue やプルリクエストには、非公開の RTL、認証情報、実案件の波形や結果ファイルを添付しないでください。

| パス | 内容 |
| --- | --- |
| [`service/`](service) | 読取サービス。厳密な JSON、ルート内に限った参照、フォーマル・シミュレーション・UNR の読み取り、IPC-01 |
| [`src/`](src) | 拡張機能。サービスのクライアント、Runs・Formal・Coverage / UNR・比較のビュー、詳細、UI-09 の比較 |
| [`tests/`](tests) | 固定データ、読み取り、通信の Python の試験 |
| [`test/`](test) | クライアントと比較の TypeScript の試験と、VS Code の中で動く試験 |
| [`l10n/`](l10n)、`package.nls*.json` | メッセージと拡張機能の登録項目の日本語訳 |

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
| [開発引き継ぎ](HANDOFF.ja.md) | Claude Code が最初に実装する範囲と完了条件 |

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
