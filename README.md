# kirimasim-vscode

kirimasim シリーズの検証結果を VS Code で調べる拡張機能の設計資料です。たとえば、未達の cover を選び、その RTL を開き、到達する入力列が既に見つかっているか確認する一連の操作を目指します。

**仕様案 0.2 · 2026年12月14日**　現在は仕様策定段階です。インストールできる拡張機能や VSIX はまだありません。

| 資料 | 読みどころ |
|---|---|
| [要求・動作仕様書](docs/spec.ja.md) | 利用場面、画面、コマンド、構成、開発順 |
| [入出力・連携仕様](docs/interfaces.ja.md) | 参照した版、JSON の読み方、Python サービスとの通信、信号と時刻の対応 |
| [受け入れ試験](docs/acceptance.ja.md) | FSM の例、正常系と異常系、WSL・SSH での試験 |
| [開発引き継ぎ](HANDOFF.md) | Claude Code が最初に実装する範囲と完了条件 |

## 仕様案 0.2 で確認できる例

[シミュレーション](docs/example/runs/example/idle-result.json)では `cp_10` は4試行で成功0回です。[UNR の scan](docs/example/scan/report.json) はこの点を「未達・到達性は未検査」と記録します。一方、入力を自由にした[フォーマル例](docs/example/report.json)ではサンプル2で到達します。もう一つの `cp_11` は深さ3で到達例がなく、全体は未決着です。

[受け入れ試験](docs/acceptance.ja.md)には、この3つを並べたときの表示と、同じ設計だと確認できない場合の扱いを記載しています。`python3 tests/test_examples.py` で固定データと通信例を検査できます。VS Code や検証器は不要です。

## 最初の利用場面

1. シミュレーション、フォーマル検証、UNR の保存済み結果を選びます。
2. シミュレーションの未達点と、検証器が見つけた到達例を並べます。
3. ソースとの対応を確認できた点から RTL に移動します。対応が不明なときは、必要な情報と元の座標を示します。

その後、実行・停止、階層とカバレッジ、回帰結果、Surfer による波形表示、回路図とソースの連動へ広げます。コマンドラインからの検証は引き続き単独で実行できます。

[本体 P13 の波形連携計画](https://github.com/kurochan001/kirimasim/blob/e346357ceae6a465df6c5b267039b09a81aa8012/docs/notes/p13-waveform-viewer-plan.ja.md) と [P14 の統合デバッグ提案](https://github.com/kurochan001/kirimasim/blob/e346357ceae6a465df6c5b267039b09a81aa8012/docs/notes/p14-integrated-debug-plan.ja.md) を参照しています。本資料では VS Code 側の拡張案を定めます。本体の承認状態や各検証器の出力仕様は変えません。
