# 入出力と連携仕様

仕様案 0.1 · 2026年12月14日 · [要求・動作仕様書](spec.ja.md) · [試験](acceptance.ja.md)

## 1. 参照した版

以下は設計時に照合した資料です。実行時に特定のコミットを自動取得しません。発行元の形式と、後述する拡張機能内の通信案を分けます。

| 提供元 | 確認した契約 |
|---|---|
| kirimasim | [CLI](https://github.com/kurochan001/kirimasim/blob/e346357ceae6a465df6c5b267039b09a81aa8012/docs/spec/CLI.md)、[設計照会](https://github.com/kurochan001/kirimasim/blob/e346357ceae6a465df6c5b267039b09a81aa8012/docs/spec/INTROSPECTION_SPEC.md)、[カバレッジ](https://github.com/kurochan001/kirimasim/blob/e346357ceae6a465df6c5b267039b09a81aa8012/docs/spec/ASSERTION_COVERAGE_SPEC.md) |
| kirimasim-formal | [InFormal フォークの追加 CLI](https://github.com/kurochan001/kirimasim-formal/blob/2e6dd928f2a91f3792948bd2de36adc9cdc6eb3f/kirima/README.ja.md) |
| kirimasim-formal-native | [slang＋Z3 版](https://github.com/kurochan001/kirimasim-formal-native/blob/71b5a55335dda0256ff2bb2434da3f0ba2bc34e4/README.ja.md) |
| kirimasim-formal-tests | [両検証器の共通仕様](https://github.com/kurochan001/kirimasim-formal-tests/blob/bd45d8b208ee0324d142b922406e3f6812475fd2/docs/spec.ja.md) |
| kirimasim-unr | [仕様 0.2](https://github.com/kurochan001/kirimasim-unr/blob/ac8f5778eed5cabc7def1dc2d8830afb3d315c60/docs/spec.ja.md)、[点ごとの出力](https://github.com/kurochan001/kirimasim-unr/blob/ac8f5778eed5cabc7def1dc2d8830afb3d315c60/kirimasim_unr/scan.py)、[完了記録の公開](https://github.com/kurochan001/kirimasim-unr/blob/ac8f5778eed5cabc7def1dc2d8830afb3d315c60/kirimasim_unr/report.py) |
| kirimasim-regress | [回帰テストの出力](https://github.com/kurochan001/kirimasim-regress/blob/d0baa336ffc52929b920576d766c4ee283c209ee/README.ja.md) |
| 本体の将来計画 | [P13 波形連携](https://github.com/kurochan001/kirimasim/blob/e346357ceae6a465df6c5b267039b09a81aa8012/docs/notes/p13-waveform-viewer-plan.md) は計画承認済み、[P14 統合デバッグ](https://github.com/kurochan001/kirimasim/blob/e346357ceae6a465df6c5b267039b09a81aa8012/docs/notes/p14-integrated-debug-plan.md) は提案段階 |

## 2. レポートの読取規則

**IO-01 共通**　JSON は UTF-8 とし、ファイル名が同じ `report.json` でも `schema` で識別します。既知の版で追加された未知フィールドは無視できます。必須欄欠落、型違い、重複キー、未知の版、壊れた JSON ではその入力を隔離し、ファイル名、問題の欄、理由を表示します。未知の状態名は原文を示し、成功扱いしません。新規ディレクトリの読込で複数の候補が見つかれば選択させます。既存の実行結果は消しません。

### IO-02 シミュレーション

`kirimasim.result/1` の `tool`、`stage`、`exit_code`、`args`、`seed`、診断を読みます。シミュレーション段階では `end.reason`、`end.time`、`reports` と `files` を確認します。終了コード0とテスト合格を分け、`assertion_failures`、エラー、時間制限での打ち切りを表示します。構文解析で止まった実行にシミュレーション時刻を補いません。

`files.waveforms` と `files.coverage` の相対パスは実行時のディレクトリから解決します。履歴だけで基準が一意に復元できなければ選択を求めます。ファイルの末尾名だけで対応付けません。`end.time.steps` の10進文字列と精度を保持します。

### IO-03 フォーマル検証

`kirimasim-formal/1` の `backend` は `informal` または `native` です。`top`、`depth`、`assumptions`、全体 `status`、`properties[]` を読みます。個別項目のキーは実行 ID、トップ、種類、ラベルです。深さ N のサンプル範囲は 0 から N−1 です。ラベルの重複、対象0件、範囲外の `sample` は形式の不整合として示します。

| 全体の判定 | 実行時の終了値 | 表示上の注意 |
|---|---:|---|
| `BOUNDED_SAFE` | 0 | 指定深さで違反なし。深さを必ず併記 |
| `COVERED` | 0 | 必須 cover に到達 |
| `FAILED` | 1 | 反例あり。対象と証拠を開く |
| `INCONSISTENT` | 2 | 仮定の下で必要な長さの経路なし。短い反例も保持 |
| 入力不備・対象なし | 2 | レポートがないことがある。診断を提示 |
| 実行エラー | 3 | 出力欠落や壊れた証拠を明示 |
| `INCONCLUSIVE` | 4 | 未決着。個別に確認できた到達例を表示 |

- `properties[].status` と全体の `status` は別欄です。実プロセスの終了値が不明な履歴には、推定した終了値を実測値として記載しません。
- `vcd` はレポートのディレクトリ基準で検査します。`trace` はサンプル行の表で開き、存在しない物理時刻を作りません。証拠が欠落したら生の判定を保持し、証拠未確認の表示とします。
- 独自版の `NOT_REACHED` とフォークの `INCONCLUSIVE` の原文を保存します。両方とも到達不能の証明には使えません。各検証器の出力を任意に `PROVEN` や `UNREACHABLE` に変換しません。
- 異なる実行の比較には同じ展開条件、初期値、仮定、対象、サンプルの範囲が必要です。BMC の未決着と別方式の到達は両立し得ます。独立した検算や再生を行ったという表示には、その記録が必要です。

### IO-04 UNR

U0 の入力は `scan` の実行ディレクトリです。`manifest.json` の `schema=kirimasim-unr.manifest/1`、`complete=true`、コマンド、終了値を確認します。`outputs` に記録された次の3ファイルについて、相対パスとファイルの生バイト列の SHA-256 を確認します。欠落、重複、差し替え、ハッシュ不一致の結果は未完了または不整合とし、統合表示しません。

| ファイル | schema | 主な検査 |
|---|---|---|
| `points.json` | `kirimasim-unr.points/1` | 点 ID、`name`、`label`、`source.plan` と `source.coverage`、`counters`、各キーと警告 |
| `report.json` | `kirimasim-unr.report/1` | `results` を ID で結合。抽出分類と判定の件数がそれぞれ `selected` と一致し、対象 ID の集合と各点の分類も一致 |
| `review-candidates.json` | `kirimasim-unr.review/1` | U0 の `candidates` は空。候補と承認を混同しない |

`HIT` は既達、`MISS` は未達、`NO_ATTEMPT` は試行なし、`UNSUPPORTED` は未対応、`MAPPING_ERROR` は照合エラーです。前二者は U0 では `verdict=NOT_RUN`、`reason=SCAN_ONLY` です。`SOURCE_CHANGE_NOT_DETECTABLE` 等の警告は画面に残します。`scan` 時点のソースのハッシュだけでシミュレーション時の同一性は保証できません。

U1a の InFormal 連携、U1b の独自版比較、U2 の証明検査は、発行元が実装し、入力例で確認できた段階で表示を追加します。未実装の `analyze` を既定コマンドに含めません。U0 が未達と報告しただけで除外候補を作ることはありません。

### IO-05 階層とカバレッジ

`kirimasim.introspect/1` は `inspect` の標準出力から取得します。P8 M1 の静的情報に限ります。インスタンスの完全パス、ポートの宣言順と方向、型の `packed`・`unpacked`、範囲の `left`・`right`、値と型のパラメーターおよび上書き元を保持します。幅16の `[31:16]` を `[15:0]` と表示しません。エスケープ識別子の内部のドットや角括弧を階層区切りに使いません。

`kirimasim.coverage/1` は機能カバレッジとコード計測を分けて読みます。

| 場所 | 意味と注意 |
|---|---|
| `directives` | `cover-property` の `attempts`、`successes`、`vacuous` は別の値です。`cover-sequence` の `matches` と混ぜません |
| `points` と `unmeasured` | bin 等の測定値と未計測の理由。必要ヒット数を確認して表示 |
| `code.points` | `code.definitions=code-1` の行・分岐。種別、インスタンス、ソース位置、`ordinal` で識別し、`arm` と `count` を表示 |
| `code.unmeasured` | `reason` を表示。実行回数ゼロの測定点と区別 |

本体の確認版には P12 M1・M2 があります。旧版や計測無効時は `code` がなくても正常です。行・分岐のゼロ件を UNR U0 の対象に変換しません。同一行の複数の文や分岐方向を潰しません。64ビットのカウンターは Python で整数として読み、画面には10進文字列で渡します。

### IO-06 回帰テスト

読取の起点は `results.jsonl` です。`summary.md`、`junit.xml`、個別ログがあれば参照します。出力元の run ID、テスト、seed、判定、ログ位置を、入力版で得られる範囲で表示します。テスト名の重複や再実行を1件にまとめません。行ごとに検査して壊れた行番号を示し、その回帰を「一部のみ読込」とします。合否の再評価、Excel 再生成、カバレッジ除外の適用は回帰ツールの責務です。

## 3. CLI 起動の仕様案

下記は V1 で組み立てる引数の例です。`run-01` は新規の実行用親ディレクトリです。記録済みの `args` から実行を復元するときも、利用者の確認を経て新しい出力先を使います。別々のコマンドの例であり、一括実行スクリプトではありません。

```text
kirimasim --state=4 --top=tb --result=run-01/result.json --coverage=run-01/coverage.json --code-coverage=line,branch --wave=run-01/waves.vcd fsm.sv tb.sv +idle
kirimasim inspect --top=tb fsm.sv tb.sv --depth=all --format=json
kirimasim-formal fsm 3 fsm.sv run-01/informal
kirimasim-formal-native fsm 3 fsm.sv run-01/native
kirimasim-unr scan docs/example/plan.json --out run-01/scan
```

最後の例は UNR リポジトリの例題用です。`plan.json` が参照するシミュレーション出力を先に用意します。上の `run-01/result.json` を暗黙に参照しません。本体の版が `--code-coverage` を受け付けなければ、計測条件を黙って変更せず理由を示します。

## 4. 拡張機能と Python サービスの内部通信案

**IPC-01**　これはこのリポジトリの提案です。P9 の制御プロトコルや WCP とは独立です。信頼済みのルートごとに必要時にサービスを起動します。標準入出力は UTF-8 の JSON を1行に1件、診断は標準エラーとします。子プロセスの出力を制御用の標準出力に混ぜません。

| メソッド | 意味 |
|---|---|
| `hello` | プロトコル版と `capabilities` を返す。利用できる操作だけを有効化 |
| `results.open` | ルートからの相対パスを受けて形式を検査し、`runId`、種別、件数、警告を返す |
| `results.list` | `runId`、対象ビュー、絞り込み、`limit`、任意の `cursor` で参照。次ページがなければ `next=null` |
| `results.detail` | 実行 ID と項目 ID から詳細、出典、証拠の参照を返す |
| `runs.start` ・ `runs.cancel` | V1 以降。許可済みの実行種別と検査済みの設定を受け取る。任意のシェル文字列は受け付けない |

`id` は要求ごとに一意の文字列です。応答は同じ `id` と `result` または `error` の一方を持ちます。例は初回の機能交渉です。

```json
{"v":1,"id":"q1","method":"hello","params":{}}
```

```json
{"v":1,"id":"q1","result":{"capabilities":["results.open","results.list","results.detail"]}}
```

応答の例です。エラー時には再試行の可否と理由を含めます。

```json
{"v":1,"id":"q2","error":{"code":"INCOMPLETE","message":"manifest.json がありません","retryable":true}}
```

- `v` が未対応なら互換性エラーとし、実行機能を無効にします。上の版番号と各ツールの `schema` は独立です。
- 非同期通知は `event`、`runId`、実行内の単調増加番号 `seq`、`data` を持ちます。`runs.progress`、`runs.log`、`runs.finished` を区別し、終端の後の進捗で結果を巻き戻しません。
- ページは既定100件、上限500件を初期案とします。`cursor` は同一実行・同一フィルターでのみ有効です。実行を切り替えたら前の応答を現在の詳細欄へ反映しません。
- 形式不正は `INVALID_INPUT`、未知版は `UNSUPPORTED_SCHEMA`、ソース位置の未確定は `UNRESOLVED_SOURCE`、出力不整合は `INTEGRITY_ERROR`、未完了は `INCOMPLETE`、機能不在は `UNAVAILABLE` とします。通信切断時は未完了の要求を終了し、再接続には再度 `hello` を要求します。

## 5. ソース・信号・時間の対応

**MAP-01**　ワークスペース、設計の識別値、トップ、インスタンス、ソース対応表、信号またはプロパティ、ビット範囲を確認します。`source=[file,line,column]` の先頭は発行元のソース表の番号です。計画のソース配列の添字と決めつけません。ソース表や明示的対応表がないときは、位置を推測してエディタを開くことを避けます。ラベルだけのフォーマル出力から同名の別インスタンスへ移動しません。

**MAP-02**　座標の起点と列の単位を発行元の版ごとに確認し、VS Code の0始まりの行と UTF-16 単位の列に変換します。列の変換根拠がなく、ファイルと行だけが確実なら行だけを示します。マクロ展開、include、同一行の複数文、編集後の RTL を試験します。

**MAP-03**　フォーマルのサンプル、再生波形の時刻、シミュレーションの時刻を区別します。`sample=2` を `2 ns` と解釈しません。例題の再生時に立ち上がりが 5、15、25 ns と記録され、観測点の対応も確認できたときだけ、サンプル2を25 ns に結びます。波形の同一時刻内に更新前後の差がある場合は、観測区間を特定できるまで値を同一視しません。

**MAP-04**　P13 の波形制御はサービス経由の WCP クライアントに集約します。当初の方向は VS Code での選択から Surfer への移動です。逆方向は該当イベントと対応版を確認してから追加し、通知元と選択番号で循環を防ぎます。切断や再開後は古い信号値を消します。4値の X/Z、ビット範囲、時間精度は保持します。

**MAP-05**　回路図は P14 案に従い、ソース位置と階層パスを持つ SIR 由来のグラフを使います。P8 M1 の階層だけから論理の依存関係を推定しません。配置中も選択と中止を受け付け、大きいグラフは階層を折りたたみ、省略数を表示します。

## 6. VS Code 側の参照資料

[Tree View](https://code.visualstudio.com/api/extension-guides/tree-view)、[Webview](https://code.visualstudio.com/api/extension-guides/webview)、[ワークスペースの信頼](https://code.visualstudio.com/api/extension-guides/workspace-trust)、[リモート開発](https://code.visualstudio.com/api/advanced-topics/remote-extensions) を実装の参照先とします。
