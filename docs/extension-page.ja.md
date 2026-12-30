# VS Code 用の kirimasim

[English](extension-page.md) · [詳しい使い方](../README.ja.md) · [困ったときは](troubleshooting.ja.md) · [FAQ](faq.ja.md) · [変更履歴](../CHANGELOG.ja.md) · 英語版が正本で、食い違ったときは英語版に従います。

VS Code から [kirimasim](https://github.com/kurochan001/kirimasim) で SystemVerilog のシミュレーションを実行し、そのまま結果を調べられます。シミュレーションで未達だった点をフォーマル検証の結果と比べる、数値のもとになった RTL を開く、モジュールを回路図で見る、といったことができます。

**保存済みの SystemVerilog の lint 報告を確認する**　開発版で報告と照合用ファイルを選ぶには **lint 報告を開く…**、[判定の出力フォルダー](lint.ja.md#回帰前の-lint-判定を開く)を選ぶには **回帰前の lint 判定を開く…** を使います。「問題」には未開封ファイルの指摘も出ます。**lint の指摘を表示…** で除外の詳細を確認できます。CLI のインストールは不要です。公開版 v0.1.0 にはこれらのコマンドがありません。

アナログ回路には [kirimaspice v0.0.5](https://github.com/kurochan001/kirimaspice/releases/tag/v0.0.5) を使います。ワークスペースのホストで[ソースからビルド](https://github.com/kurochan001/kirimaspice/blob/v0.0.5/README.ja.md#ビルド)し、実行ファイルを `kirimasim.spicePath` に指定します。信頼済みのフォルダーで `.sp` ファイルを開き、**SPICE 回路図を開く** または **SPICE ネットリストを実行…** を選びます。[拡張機能の初版 v0.1.0](https://github.com/kurochan001/kirimasim-vscode/releases/tag/v0.1.0) には、これらのコマンドがありません。[拡張機能の main をビルド](../README.ja.md#ビルドと試験)すると使えます。

結果を比べるのは、同じ設計のものだと確かめられたときだけです。未決着の結果を証明済みとは表示しません。保存済みの結果は読み取り専用で、実行するたびに新しいディレクトリへ出力します。

![設計ビューの横に開いた回路図。設計ビューには、モジュール accumulator と、その子 link、front、half[0].add、half[1].add が並ぶ。回路図では、左からポート take、raw、clk、clear が入り、右へ busy、held、high、low が出る。](images/v3-schematic.ja.png)

## できること

| やりたいこと | ほかに必要なもの |
| --- | --- |
| シミュレーション、フォーマル検証、UNR、回帰テストの[保存した結果を開いて比べる](../README.ja.md#v0-の使い方) | なし |
| 編集中の SystemVerilog に[保存済みの lint の指摘を表示する](lint.ja.md) | kirima-lint の報告と別に保存した照合用の構成・入力 |
| [回帰前の lint 判定を確認する](lint.ja.md#回帰前の-lint-判定を開く) | `report.json` と、報告のハッシュと終了コードを記録した `selected.json` がそろったフォルダー |
| [シミュレーションを実行](../README.ja.md#kirimasim-を実行するv1)し、カバレッジを見て、数値のもとになった RTL を開く | kirimasim |
| [設計を解析](../README.ja.md#保存した設計階層を表示するv1)し、[回路図を描く](../README.ja.md#回路図を表示するv3) | kirimasim 0.7.4 以降 |
| ネットリストの横に [SPICE の回路図を表示する](../README.ja.md#spice-のネットリストを図で表示するs2) | 0.0.4 以降の [kirimaspice](https://github.com/kurochan001/kirimaspice) |
| [SPICE のネットリストを実行](../README.ja.md#spice-のネットリストを実行するs1)し、波形を見る | kirimaspice 0.0.4 以降 |
| [ネットリストを編集](../README.ja.md#ネットリストを編集するs7b)し、過渡解析を[一時停止](../README.ja.md#実行を一時停止し途中の波形を見るs3)して[設定を変更](../README.ja.md#実行中に設定を変えるs4)する | kirimaspice 0.0.5 以降 |
| 測定結果と[動作点の値](../README.ja.md#回路図に値を表示するs5)を見て、信号を追加記録する。失敗後に未収束ノードを確認する | kirimaspice 0.0.5 以降 |
| Newton 反復の設定を変えて[同じステップを再試行](../README.ja.md#収束しなかったステップを試し直すt50)する | v0.0.5 公開後の `retryStep/1` 対応版 kirimaspice |
| 信号と時刻を指定して[波形を開く](../README.ja.md#surfer-で波形を開くv2) | Surfer 0.7.0 とローカルのフォルダー |
| [UVM プロジェクトを作る](../README.ja.md#new-uvm-project) | Git と [kirimasim-uvm-template](https://github.com/kurochan001/kirimasim-uvm-template) のクローン |
| [フォーマル検証を実行する](../README.ja.md#フォーマル検証を実行するv1) | [kirimasim-formal-native](https://github.com/kurochan001/kirimasim-formal-native) または [kirimasim-formal](https://github.com/kurochan001/kirimasim-formal) |
| [UNR 計画をスキャンする](../README.ja.md#unr-計画をスキャンするv1) | [kirimasim-unr](https://github.com/kurochan001/kirimasim-unr) |
| 検証計画から[回帰テストを実行する](../README.ja.md#回帰テストを実行する)、[失敗した試行を再実行する](../README.ja.md#失敗した試行を再実行する) | [kirimasim-regress](https://github.com/kurochan001/kirimasim-regress) |
| [UVM プロジェクトの回帰テストを実行する](../README.ja.md#uvm-プロジェクトの回帰テストを実行する)。カバレッジも統合する | プロジェクトが使うツール（kirimasim、kirimasim-regress など） |

フォーマル検証器、kirimasim-unr、kirimasim-regress には、まだリリースがありません。それぞれのリポジトリの手順に従って用意してください。

## 動作環境

- デスクトップ版 VS Code 1.90 以降。
- Linux、macOS、または Windows＋WSL2。WSL2 を使わない Windows とブラウザー版の VS Code には[対応していません](faq.ja.md#どの環境で使えますか)。
- ファイルのあるホストに Python 3.12 以降。`PATH` の `python3` が古い場合は、`kirimasim.pythonPath` で指定します。

## はじめに

1. 信頼できるフォルダーを開きます。制限モードでは、Python もほかのツールも起動しません。
2. アクティビティバーの **Kirimasim** を開きます。
3. **Runs** で **結果を開く…** を選び、保存済みの結果を指定します。リポジトリの[例のファイル](example)は、シミュレーターがなくても開けます。
4. シミュレーションを実行するには、ユーザー設定の `kirimasim.executablePath` に信頼できる [kirimasim](https://github.com/kurochan001/kirimasim/releases) を指定し、**▶ シミュレーションを実行…** を選びます。

ファイルからインストールした拡張機能は、自動では更新されません。新しい版は[リリースのページ](https://github.com/kurochan001/kirimasim-vscode/releases)で公開します。

## ライセンス

Apache License 2.0 with LLVM Exceptions です。パッケージには [elkjs](https://github.com/kieler/elkjs/tree/0.12.2) 0.12.2 が、変更なしで別のファイルとして入っています。elkjs のライセンスは Eclipse Public License 2.0 で、ソースコードはリンク先のリポジトリにあります。詳しくは [README のライセンスの節](../README.ja.md#ライセンス)を参照してください。
