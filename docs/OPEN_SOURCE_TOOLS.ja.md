# kirimasim-vscode が認めているオープンソースツールと用途

[English](OPEN_SOURCE_TOOLS.md) · [README](../README.ja.md) · [AI 開発方針](../AI_POLICY.ja.md)

拡張機能はコマンドを実行し、結果を表示します。判定の根拠を元の実行までたどり、実行前にワークスペースの信頼設定、引数、データの送信先を確認します。

表では最低要件（≥）、固定版、動作確認例を区別します。ツールは記載した用途に限って使います。

| ツール | 認められている用途 | 利用条件と制限 | 根拠 |
| --- | --- | --- | --- |
| kirimasim、kirimaspice | 設計の調査、回路図の描画、シミュレーションの実行に使います。 | 解析を行わない `kirimaspice inspect` と解析実行を区別し、実行ファイルと入力を記録します。 | [リファレンス](reference.ja.md) |
| kirimasim-formal、kirimasim-formal-native、kirimasim-unr | 形式検証や U0 スキャンを起動し、報告を表示します。 | 検査器の仮定と深さを残します。スキャンだけでは到達不能を証明できません。 | [リファレンス](reference.ja.md) |
| kirimasim-regress、kirimasim-uvm-template、Surfer | 計画と UVM タスクを実行し、VCD・FST を開きます。 | 選択した案件のコマンドを確認し、波形と元の試行を対応付けます。 | [リファレンス](reference.ja.md) |
| Node.js、npm、TypeScript、Python ≥ 3.12 | 拡張機能をコンパイルし、模擬設計で検査します。 | パッケージで指定した Node.js の範囲に従い、テストデータや画面例に非公開の作業領域を含めません。 | [package.json](../package.json) · [check-macos.sh](../scripts/check-macos.sh) |

## 一覧にない用途とソースコードの扱い

一覧にないツールや用途は、名前、版、目的、根拠にしたい情報を添えて事前に[保守者に確認](https://github.com/kurochan001/kirimasim-vscode/issues/new/choose)してください。CI で使用した実績だけで、出力を期待値の根拠にはできません。

ツールの実行許可はソースの閲覧や移植の許可を含みません。実装担当には GPL・LGPL のソースを渡しません。[商用 EDA ツールの制限と承認手順](../AI_POLICY.ja.md)に従ってください。
