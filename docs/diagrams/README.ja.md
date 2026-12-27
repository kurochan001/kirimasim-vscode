# SVG の図

[English](README.md) · 英語版が正本で、食い違ったときは英語版に従います。 · [README](../../README.ja.md) · [要求・動作仕様書](../spec.ja.md) · [入出力仕様](../interfaces.ja.md)

kirimasim-vscode の仕様を説明する図です。SVG ファイルそのものが編集用の元データです。文字、パス、図形と、ファイル内のスタイル、白い背景だけで描いているので、Mermaid の描画機能、外部フォント、スクリプトがなくても表示できます。操作手順の図は現在使える機能を示します。開発段階の図には将来の計画も含みます。図と本文が食い違うときは本文が正です。

| 図 | 示すこと | 使っている場所 |
|---|---|---|
| [作業の流れ](workflow.ja.svg) | 各操作と、書き出すファイル、表示するビュー | [README](../../README.ja.md#目的別の使い方) |
| [実行ごとのファイル](run-directory.ja.svg) | `runs/<id>/` の各ファイルを、何がどの順で書くか | [リファレンス](../reference.ja.md#実行ごとのファイル) |
| [実行前後の照合](run-checks.ja.svg) | ファイルを照合する6つの時点と、違いがあったときの動作 | [リファレンス](../reference.ja.md#実行前後の照合) |
| [ソースへ移動](go-to-source.ja.svg) | 結果から RTL を開く条件と順序 | [README](../../README.ja.md#カバレッジから-rtl-を開く) |
| [コードが動く場所](code-map.ja.svg) | V0〜V2 のソースファイルを、拡張機能ホストと4種類の Python プロセスに分けた図 | [README](../../README.ja.md#ビルドと試験) |
| [UVM のフォルダー](uvm-folders.ja.svg) | クローン、既存の親フォルダー、開き直すときに選ぶ新規フォルダー | [UVM の準備](../uvm.ja.md#準備) |
| [セットアップ時間の違反](timing-setup.ja.svg) | `timing.sv` で 3 ns の区間内に起きる 2 回のデータ変化 | [サンプルのシミュレーション](../../README.ja.md#タイミング違反の読み方) |
| [式と FSM のカバレッジ](control-coverage.ja.svg) | `control.sv` の最初の 4 回の立ち上がりでの短絡評価と状態遷移 | [設定 4](../../README.ja.md#式とfsmのカバレッジ) |
| [New UVM Project](uvm-project.ja.svg) | ワークスペースホスト、プレビュー、承認後の作成と資料の確認 | [UVM の要求仕様](../spec.ja.md#uvm-プロジェクト) |
| [例題の FSM](fsm-example.ja.svg) | UNR の例題の状態、cp_10 の到達例、保存済みの各結果が cp_10 と cp_11 について示すこと | [README](../../README.ja.md#同梱の例で確認できること)、[仕様書第2節](../spec.ja.md#2-利用例と期待する判断) |
| [サンプルと再生時刻](samples-and-time.ja.svg) | cp_10 の到達例の `trace` の行と、サンプル2を 25 ns に結び付けてよい条件 | [入出力仕様 MAP-03](../interfaces.ja.md#5-ソース信号時間の対応)、[受け入れ試験第1節](../acceptance.ja.md#1-最初の画面を確認する)、[FAQ](../faq.ja.md#サンプル2は何-ns-ですか) |
| [構成](architecture.ja.svg) | 拡張機能、Python サービス、それらがつながる先と、各部分が加わる段階 | [仕様書第3節](../spec.ja.md#3-構成と責務) |
| [比較（UI-09）](compare-flow.ja.svg) | 比較の手順と3通りの結果 | [仕様書第2節](../spec.ja.md#ui-09-v0-での比較手順) |
| [IPC-01 の通信例](ipc-sequence.ja.svg) | V0 での拡張機能と読取サービスのやり取り | [入出力仕様第4節](../interfaces.ja.md#v0-の通信例) |
| [UNR の scan の検査](unr-scan-check.ja.svg) | scan の実行ディレクトリを開くときの検査の順序と、未完了・不整合の扱い | [入出力仕様 IO-04](../interfaces.ja.md#io-04-unr) |
| [V0 で開いた結果の状態](v0-run-states.ja.svg) | 開いた結果が「開いている」「隔離」「変更あり」「接続切れ」になる条件と、開き直しと閉じる操作 | [仕様書第5節](../spec.ja.md#5-実行と保存)、[FAQ](../faq.ja.md#開いた後で-rtl-や結果ファイルを編集するとどうなりますか) |
| [V1 の実行の状態](run-states.ja.svg) | V1 の実行の状態と移り方 | [仕様書第5節](../spec.ja.md#5-実行と保存) |
| [段階](roadmap.ja.svg) | V0〜V4 と、それぞれが依存するもの | [README](../../README.ja.md#開発の状況)、[仕様書第7節](../spec.ja.md#7-実装順と完了条件) |
| [関連リポジトリ](related-repositories.ja.svg) | 拡張機能がシリーズの各リポジトリから読むファイル | [README](../../README.ja.md#kirimasim-シリーズ) |
| [どこで何が動くか](hosts.ja.svg) | ローカル、WSL2、Remote SSH での、ウィンドウ、拡張機能、ツール、Surfer の場所 | [FAQ](../faq.ja.md#wsl-や-ssh-の接続先では拡張機能はどこで動きますか) |
| [ファイルの通知（RUN-05）](change-check.ja.svg) | 通知のあったファイルを「変更あり」とするかどうかの決め方 | [困ったときは](../troubleshooting.ja.md#ファイルが変わった後) |
| [実行のハッシュ](run-hashes.ja.svg) | シミュレーションのどのファイルがどのファイルの SHA-256 を記録し、変わると何を表示しないか | [困ったときは](../troubleshooting.ja.md#ファイルが変わった後) |
| [V0 のコードが動く場所](v0-code-map.ja.svg) | 拡張機能と読取サービスのファイルと、その間の接続 | [開発履歴](../history.ja.md#v0-の実装) |
| [SPICE 対応の構成](spice-structure.ja.svg) | 画面、サービス、ファイルと、それぞれの段階。S2 の部分は実装済み | [SPICE 対応計画](../spice.ja.md#設計判断) |
| [配置の試作](spice-layout-trial.ja.svg) | 同じ増幅器を、elkjs だけの場合と、電流の経路から段を決めた場合で配置した結果 | [SPICE 対応計画](../spice.ja.md#設計判断) |
| [SPICE の実行の状態](spice-run-states.ja.svg) | 提案する開始、一時停止、再開、停止の流れ | [SPICE 対応計画](../spice.ja.md#実行) |
| [ネットリストから描いたレギュレータ](spice-s0-ldo.ja.svg) | 位置を手で指定せずに試作 S0 が描いた回路図 | [S0 の結果](../spice-s0.ja.md#回路図) |

`.svg` と `.ja.svg` は同じコミットでそろえて直します。両方の言語でレイアウト、つながり、`viewBox` を同じに保ち、各ファイルの `<desc>` を資料の画像の代替テキストと同じ文にします。この2点は `tests/test_examples.py` が検査します。編集後は、日本語フォントの代替表示も含め、ブラウザーで文字と線の表示を確かめます。
