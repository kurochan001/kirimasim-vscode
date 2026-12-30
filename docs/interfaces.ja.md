# 入出力と連携仕様

[English](interfaces.md) · [README](../README.ja.md) · [要求・動作仕様書](spec.ja.md) · [受け入れ試験](acceptance.ja.md) · [用語集](glossary.ja.md) · [FAQ](faq.ja.md) · 英語版が正本で、食い違ったときは英語版に従います。

仕様案 0.2 · 2026年12月30日更新

## 1. 参照した版

拡張機能で参照する契約と今後の計画を、確認したリビジョンごとに示します。試験に使用したツールの版は[統合試験の結果](acceptance.ja.md#統合試験の結果)を参照してください。拡張機能が各リポジトリを自動取得することはありません。

| 提供元 | 確認した契約 |
|---|---|
| kirimasim | [CLI](https://github.com/kurochan001/kirimasim/blob/e346357ceae6a465df6c5b267039b09a81aa8012/docs/spec/CLI.ja.md)、[設計照会](https://github.com/kurochan001/kirimasim/blob/e346357ceae6a465df6c5b267039b09a81aa8012/docs/spec/INTROSPECTION_SPEC.ja.md)、[カバレッジ](https://github.com/kurochan001/kirimasim/blob/e346357ceae6a465df6c5b267039b09a81aa8012/docs/spec/ASSERTION_COVERAGE_SPEC.ja.md) |
| kirimasim 0.7.1 | [P8 の親インスタンスと文字列のバイト列](https://github.com/kurochan001/kirimasim/blob/e7a1e0c8ec14e071816d09c5d89eeeda22cd0157/docs/spec/INTROSPECTION_SPEC.ja.md)、[P12 のソース名と K1・M4・M5](https://github.com/kurochan001/kirimasim/blob/e7a1e0c8ec14e071816d09c5d89eeeda22cd0157/docs/spec/ASSERTION_COVERAGE_SPEC.ja.md) と[カウンターの意味](https://github.com/kurochan001/kirimasim/blob/e7a1e0c8ec14e071816d09c5d89eeeda22cd0157/docs/spec/VALUE_SEMANTICS.ja.md) |
| kirimasim-formal | [InFormal フォークの追加 CLI](https://github.com/kurochan001/kirimasim-formal/blob/2e6dd928f2a91f3792948bd2de36adc9cdc6eb3f/kirima/README.ja.md)、[判定と VCD 参照の出力](https://github.com/kurochan001/kirimasim-formal/blob/2e6dd928f2a91f3792948bd2de36adc9cdc6eb3f/crates/informal-cli/src/bin/kirimasim-formal.rs) |
| kirimasim-formal-native | [slang＋Z3 版](https://github.com/kurochan001/kirimasim-formal-native/blob/71b5a55335dda0256ff2bb2434da3f0ba2bc34e4/README.ja.md)、[判定と trace の出力](https://github.com/kurochan001/kirimasim-formal-native/blob/71b5a55335dda0256ff2bb2434da3f0ba2bc34e4/src/main.cpp) |
| kirimasim-formal-tests | [両検証器の共通仕様](https://github.com/kurochan001/kirimasim-formal-tests/blob/bd45d8b208ee0324d142b922406e3f6812475fd2/docs/spec.ja.md) |
| kirimasim-unr | [仕様 0.2](https://github.com/kurochan001/kirimasim-unr/blob/ac8f5778eed5cabc7def1dc2d8830afb3d315c60/docs/spec.ja.md)、[点ごとの出力](https://github.com/kurochan001/kirimasim-unr/blob/ac8f5778eed5cabc7def1dc2d8830afb3d315c60/kirimasim_unr/scan.py)、[完了記録の公開](https://github.com/kurochan001/kirimasim-unr/blob/ac8f5778eed5cabc7def1dc2d8830afb3d315c60/kirimasim_unr/report.py)、[ソース名の読取](https://github.com/kurochan001/kirimasim-unr/blob/a34e720897bd37dc67fb26634644b2dc38128abc/kirimasim_unr/coverage.py) |
| kirimasim-uvm-template | [create/1 とプレビューの承認](#uvm-create1)、[試験に使用したテンプレート](https://github.com/kurochan001/kirimasim-uvm-template/commit/78a6571addd3654e99273e132e74ce52552499f8)、[回帰テストの集計（英語）](https://github.com/kurochan001/kirimasim-uvm-template/blob/1c39c8a3f1a06a0536f8687148ea11093521e854/docs/manual/REFERENCE.md#summary-of-a-regression)、[集計の出力処理](https://github.com/kurochan001/kirimasim-uvm-template/blob/1c39c8a3f1a06a0536f8687148ea11093521e854/scripts/regression.py) |
| kirimasim-regress | [回帰テストの出力](https://github.com/kurochan001/kirimasim-regress/blob/b5c0c29892ec4a790e5c259677bd9227fb30e53c/README.ja.md)、[記録](https://github.com/kurochan001/kirimasim-regress/blob/b5c0c29892ec4a790e5c259677bd9227fb30e53c/src/kirimasim_regress/run/regression.py)、[読取と試行の識別](https://github.com/kurochan001/kirimasim-regress/blob/b5c0c29892ec4a790e5c259677bd9227fb30e53c/src/kirimasim_regress/report.py)、[失敗のグループ](https://github.com/kurochan001/kirimasim-regress/blob/b5c0c29892ec4a790e5c259677bd9227fb30e53c/src/kirimasim_regress/failure_signatures.py)、[比較](https://github.com/kurochan001/kirimasim-regress/blob/b5c0c29892ec4a790e5c259677bd9227fb30e53c/src/kirimasim_regress/history.py)、[二分探索](https://github.com/kurochan001/kirimasim-regress/blob/b5c0c29892ec4a790e5c259677bd9227fb30e53c/src/kirimasim_regress/bisecting.py) |
| 本体の将来計画 | [P13 波形連携](https://github.com/kurochan001/kirimasim/blob/e346357ceae6a465df6c5b267039b09a81aa8012/docs/notes/p13-waveform-viewer-plan.ja.md) と [P14 統合デバッグ](https://github.com/kurochan001/kirimasim/blob/bfe2f374c50ce29c0481895ee8991ff6bfa343af/docs/notes/p14-integrated-debug-plan.ja.md) は、どちらも計画承認済み |

## 2. レポートの読取規則

**IO-01 共通**　JSON は UTF-8 とし、ファイル名が同じ `report.json` でも `schema` で識別します。既知の版で追加された未知フィールドは無視できます。必須欄欠落、型違い、重複キー、未知の版、壊れた JSON ではその入力を隔離し、ファイル名、問題の欄、理由を表示します。未知の状態名は原文を示し、成功扱いしません。新規ディレクトリの読込で複数の候補が見つかれば選択させます。既存の実行結果は消しません。

整数欄では `true`、`false`、小数を拒否します。`NaN` や `Infinity` も受理しません。カウンター、seed、時刻のステップ数など精度を失い得る値は Python 側で検査し、通信では10進文字列にします。未取得、`null`、ゼロを区別します。実測した終了値、ファイル内の終了値、仕様上の期待値が食い違う場合は出典を併記し、合格と集計しません。

### 保存済みの lint 報告（P1）

[エディターの例](../test/fixtures/lint)では、`kirima-lint.report/1` と別に保存した照合用の構成・入力を対にします。`results.open` にワークスペースのルートからの相対パス `path` と `lintSelection` を渡します。**回帰前の lint 判定を開く…** では選択したディレクトリの `report.json` と `selected.json` を使い、`lintGate: true` で実行記録の 2 項目を必須にします。それ以外はこのフラグを省略します。照合用のファイルは `tool`、`profile`、`configuration`、`inputs` と、指定時の `setupFiles` を持ちます。[実行時の照合記録](lint.ja.md#終了コードを記録した報告を開く)には、さらに `reportSha256`（報告のバイト列のハッシュ、小文字の 16 進数 64 桁）と `exitCode`（呼び出し側が得た整数）の両方があります。報告との不一致や片方だけの指定は受け付けません。入力の順序と役割も保ちます。設定ファイル（TOML またはファイル一覧）ごとに `path` と `sha256` を記録します。サービスは両者を比較し、先頭の 3 項目をキーの再帰的な並べ替えと空白なしの UTF-8 JSON で表して `configSha256` を再計算します。ソース、依存先、設定ファイル、ポリシーは元のバイト列を照合します。件数、解析状態、判定は選んだ検査と指摘に一致する必要があります。既知の負債は基準に登録済みで、除外は開いた日（UTC）に有効な登録と一致する場合に限ります。リンクはたどりません。解析完了時は終了コード 1 でも指摘を表示し、2 と 3 は未完了として扱います。

結果は `kind=lint` です。`results.list` に `view=lint` を指定します。各指摘は元の座標を持ちます。照合した `range` は 0 始まりの行と UTF-16 列で、開始と終端の直後を順に示します。エディターでは改行を正規化した文書のハッシュを `editors[].textSha256` と照合します。範囲を示せない場合は理由を残します。`related` 配列がある場合、`relatedLocations` の各要素を同じ方法で検査し、順序と任意のメッセージを保ちます。`results.check` は `watchedPaths` の全ファイルのバイト列を再照合し、`results.close` は選択を解放します。

既知の負債と除外のファイルは未使用の項目も含めて検査します。両ファイルを通じて `(ruleId, fingerprint)` の組は一意でなければなりません。出現回数、承認記録、UTC の日付から `new`、`known-debt`、`waived` を再判定します。`waiver` を持てるのは除外済みの指摘だけで、承認記録と完全に一致する必要があります。期限切れでも除外済みのままなら `STALE_REFERENCE`、判定に矛盾があれば `INVALID_INPUT` を返します。

`results.open` の `policyCounts` には照合先が複数の組（`ambiguous`）、一致しない既知の負債（`unmatched`）、未使用の除外（`unused`）、期限切れの除外（`expired`）の件数が入ります。開く時点で、`policyNotes` の文面や指摘件数とは独立に照合した入力から計算します。項目が重複する場合があります。

照合した除外について、`results.list` は `waiver.reason`、`waiver.reviewer`、`waiver.expires` を返します。適用した除外のどれかが有効期限の翌日（UTC）になると、`results.check` は `paths` が空でも除外ファイルのパスを含む `changed` を返します。拡張機能は期限に合わせて検査し、ウィンドウにフォーカスが戻ったときも期限を確認します。

`roleDirs` を持つ混在プロジェクトでは、入力ごとに最も近い上位ディレクトリの指定と役割を照合します。`externalDirs` に該当すれば階層の深さにかかわらず優先します。位置の分かる指摘は、リンクを作る前に入力の役割と内外の区別を照合します。分類用のディレクトリは合計 4,096 件までです。ディレクトリとソースの別名は受け付けません。

`inputs[].includes` の各要素は `name` と `path` を持ちます。`watchedPaths` には記録された解決先より先に検索する未作成の候補も含めます。`results.check` は候補の不在も再確認します。循環する参照はファイルごとに一度だけ調べます。

プロジェクト内の `unmappedReason=macro` の指摘では、個別に照合した `relatedLocations` を一覧からの移動に使います。展開自体に範囲や診断、修正案を付けません。選んだ入力にない位置、外部ソース、除外済みの指摘からのリンクは拒否します。

`KL-TB-001` の照合済みの提案は `comparison.intents` と `comparison.originalSha256` で伝えます。対応する意図は `reject-unknown` と `match-unknown` です。サービスは置換内容を検査し、報告の `remedies` 自体は送りません。エディターは実際の式のハッシュを再確認して差分を組み立てます。

### IO-02 シミュレーション

`kirimasim.result/1` の `tool`、`stage`、`exit_code`、`args`、`seed`、`files`、`timing` を読みます。`diagnostics` と `first_error` は存在する場合に表示します。プロセスの終了値だけからテストの合否を決めません。

| 入力 | Runs での扱い |
|---|---|
| `stage` が `simulation` 以外 | 到達した段階と終了理由を表示。解析のみで終了値0でもシミュレーションは未実施。`end` と `reports` を要求しない |
| `stage=simulation` | `end.reason`、`end.time`、`reports` を確認。`finish`、`quiescent`、`stop` を区別。`--max-time-ok` で終了値0の `time_limit` も打ち切り |
| `reports.assertion_failures=null` | 発生元不明の `$error` を含み件数不明。エラー数を残す。ゼロや破損として扱わない |
| `reports.assertion_failures` が整数 | `else` のない assert / assume の失敗数。既に `reports.error` に含まれるため足し直さない。ゼロでも全アサーション成功とは限らない |
| `reports.timing_violations` | 存在すれば件数を独立表示。警告扱いで終了値0のことがある。旧版で欄がなければ未取得 |

`files.waveforms` と `files.coverage` の相対パスは実行時のディレクトリから解決します。履歴だけで基準が一意に復元できなければ選択を求めます。ファイルの末尾名だけで対応付けません。`end.time.steps` の10進文字列と精度を保持します。

リーダーは `runs/<id>/result.json` の位置と、引数の先頭に並ぶ `--state=4`、`--top=`、`--result=`、`--coverage=` で V1 の出力を識別します。出力オプションは同じディレクトリ内の所定のファイルの組を指定します。この場合、`files.coverage` の各項目はワークスペースのルートからの相対パス `runs/<id>/coverage.json` で、シンボリックリンクを含まないことが条件です。参照先や作業ディレクトリが異なる場合、またはルート内の別ファイルへのリンクの場合は、ファイルを読む前に `COVERAGE_PATH_MISMATCH` と状態 `unexpected`、`expectedPath` を返します。空の配列も有効です。その他のシミュレーション結果では、引き続き複数ファイルを扱えます。

結果に `files.coverage_sha256` があれば（[kirimasim #280](https://github.com/kurochan001/kirimasim/issues/280)、`00e538d1f030` で確認）、`files.coverage` の同じ添字のファイルと対応付けます。末尾の改行を含む解析対象のバイト列から SHA-256 を計算し、記録された小文字の16進数64桁と照合します。シミュレーションの概要と、問題のないファイルの計測値は残します。

| 記録されたハッシュ | 読取サービスの応答 |
|---|---|
| 一致 | 読み込んだファイルは `coverage[i].verified=true`。測定点の詳細は `provenance.coverage.verified=true` |
| 欄なし | 両方を false として読み込む。カバレッジ単体にはシミュレーションとの対応情報がない |
| 不一致 | `COVERAGE_HASH_MISMATCH`、状態 `mismatch`、期待値 `expectedSha256`、実測値 `sha256`。解析前にこのファイルを除外 |
| 形式不備 | `COVERAGE_HASH_INVALID`、状態 `invalid`。該当する要素を除外。配列でない場合や要素数が合わない場合は全件を除外 |

複数のカバレッジファイルを参照するシミュレーションでは、**Runs**、計測行のラベル、比較候補に `files.coverage` の0始まりの添字を使います。`results.list` の項目の `file` または `results.detail` の項目の `provenance.coverage.path` を、`results.open` の `coverage` 配列で状態が `loaded` の要素の `path` と照合します。表示にはその要素の `reference` を使います。これは実行ディレクトリからの相対パスの場合があります。欠損や重複があっても添字を詰めません。添字と測定点の座標に含まれるソースファイル番号は別です。

リーダーは結果ごとに、カバレッジ用に開いた通常ファイルの解決済みパスと、デバイス番号・inode 番号の組を記録します。同じパスまたは同じファイルへの再参照は内容を読む前に除外します。状態 `unreadable` の項目と警告 `COVERAGE_UNREADABLE` の両方に、最初のフィールド名（例 `files.coverage[0]`）を `duplicateOf` として返します。最初の読み取りでハッシュが一致しなかった場合も同様です。内容が同じ独立したファイルの計測値は個別に残します。

U0 の事前検査では形式不備と不一致を拒否します。プレビューではシミュレーションとの対応を `coverageVerified` で返します。UNR の manifest が記録するのは scan 時点のバイト列です。UI-09 でそのハッシュが一致しても、旧版のシミュレーターが書き出した内容までは確認できません。

**最初のエラー（MAP-02・UI-06）**　シミュレーションが `first_error` を出力したら、V1 の実行サービスは完了時に、選択した入力を起動直前の SHA-256 と照合します。終了コードが非ゼロの場合も同様です。最後のソースのハッシュ計算後、選択した全ソースの識別情報、サイズ、時刻を起動時と照合します。変更または確認の失敗があると `sourcesVerified=false` とします。結果と終了コードは残り、読取サービスは `firstErrorSource` を返しません。

リンクを含まない `runs/<id>/result.json` では、読取サービスが要求と結果のハッシュ、元のワークスペースと作業ディレクトリ、ツール名と版、終了コード、ソースの順序や計測オプションを含む引数全体を照合します。`sourcesVerified=true` で行番号が正の値であり、`first_error.file` が選択した入力と完全に一致するとき、`results.open` は `firstErrorSource` に `path`、`sha256`、1始まりの `line`、任意のバイト単位の `column` を返します。両座標は10進文字列です。カバレッジの行数には含めません。

最初のエラーの RTL を要求するのは `results.detail` に `runId`、`itemId="firstError"`、`source=true`、0から始まるバイト位置 `offset` を明示したときだけです。[`` `line `` 指示子の規則](#5-ソース信号時間の対応)も適用します。応答の `firstErrorSource` には IO-05 の定義プレビューと同じ照合済みブロックを使います。Runs には元の座標が残ります。列を確認でき、メッセージが空でなく、種別が `error` または `fatal` なら、その実行で最後に開いたプレビューのエラーを「問題」に1件表示します。入力の編集、実行結果を閉じる操作、切断時には対象の診断だけを消します。

**エラー箇所（IO-02、IO-06）**　[CLI 2.8 節](https://github.com/kurochan001/kirimasim/blob/41245c269/docs/spec/CLI.ja.md)で `kirimasim.result/1` に任意の `error_places` が加わりました。種類、ファイル、行、列、スコープの組み合わせを最大 100 か所まで、最初の報告順に保ちます。箇所ごとの正の回数と、ほかの箇所からの報告件数 `error_reports_omitted` は 10 進文字列で渡します。ログは解析しません。一覧の形式に誤りがあっても `first_error` は残します。

シミュレーションの `results.open` は短い要約を `errorPlaces` で返します。回帰テストでは試行を展開してファイル名を一覧にし、選んだ名前を `result` に指定し、`places=true` で `results.detail` を要求します。どちらも `place={index,sha256}` に 0 始まりの添字と結果のハッシュを入れ、試行では `place` に `result` も加えます。詳細の `itemId` はシミュレーションでは `"errorPlaces"`、試行ではその ID です。メッセージは `errorPlace.next` が null になるまでその値を次のオフセット（Unicode コードポイント数）として読みます。プレビューは `sources=true` の後で `source=true` とバイト単位のオフセットを指定し、選択した結果と従来のソースの条件を再確認します。`results.waveform` では通常の選択に同じ `place` を加えます。診断再実行の波形でも選んだ箇所の最初の時刻を使い、ティックで正確に表せるときだけ移動します。試行の最初のエラーも別に参照できます。

### IO-03 フォーマル検証

`kirimasim-formal/1` の `backend` は `informal` または `native` です。`top`、`depth`、`assumptions`、全体 `status`、`properties[]` を読みます。参照版の深さ N は2〜256の整数で、`sample` は 0 から N−1 です。実行内ではトップとラベルで識別し、`kind` も照合します。assert、cover、仮定の間でも同じラベルを重複させません。対象0件、重複、範囲外の `sample` は不整合です。計画があれば対象と仮定の集合を照合し、欠落や余分な項目を表示します。計画がなければ対象の網羅性は未確認です。

**V0 で任意に指定する計画**　[formal-plan.json](example/formal-plan.json) は拡張機能独自の形式 `kirimasim-vscode.formal-plan/1` です。フォーマルレポートを開く `results.open` の `plan` にルートからの相対パスを指定します。自動探索はしません。計画にはレポートと同じ `top`、仮定のラベルの配列 `assumptions`、1件以上の対象を並べる配列 `targets` が必要です。各対象は `id` と `kind`（`assert` または `cover`）を持ちます。ラベルは空にできず、計画内で重複できません。形式の誤りやトップの違いがあれば組を開きません。

応答の `plan` は `path`、`sha256`、`matches`、`missing`（レポートに不足）、`extra`（レポートに余分）を持ちます。各差分は `id` と `kind`（仮定は `assume`）で表します。種類の変更は不足と余分の両方に出ます。不一致では `PLAN_MISMATCH` で警告し、元の判定を保持します。集合の一致だけで合格や DUT の同一性は判断しません。計画が変わった場合もレポートの変更と同様に証拠を無効にします。

| 全体の判定 | 実行時の終了値 | 表示上の注意 |
|---|---:|---|
| `BOUNDED_SAFE` | 0 | assert があり、指定深さで違反なし。必須 cover は全て到達。深さを併記 |
| `COVERED` | 0 | cover だけを検査し、全て到達 |
| `FAILED` | 1 | 反例あり。対象と証拠を開く |
| `INCONSISTENT` | 2 | 仮定の下で必要な長さの経路なし。短い反例も保持 |
| 入力不備・対象なし | 2 | レポートがないことがある。診断を提示 |
| 実行エラー | 3 | 出力欠落や壊れた証拠を明示 |
| `INCONCLUSIVE` | 4 | 未決着。個別に確認できた到達例を表示 |

- `properties[].status` と全体の `status` は別欄です。assert は `FAILED / BOUNDED_SAFE / INCONCLUSIVE`、cover は `COVERED / INCONCLUSIVE` と独自版の `NOT_REACHED` が対象です。例として全体 `COVERED` と個別 `NOT_REACHED` の混在は不整合です。全体 `INCONSISTENT` と早い反例の混在は有効です。独自版は、仮定を満たす経路が指定した深さまで続くかも調べます。この探索が途中で終わると、すべての対象が決まっていても全体は `INCONCLUSIVE` です。リーダーは判定と証拠をすべて残し、`LEGAL_PATH_UNDECIDED` の警告を付けます。フォークのレポートで同じ組合せになれば不整合です。
- 独自版の `first_illegal` は合法な経路が初めてなくなったサンプルです。フォークの `assumption_depth_raw` は生の値を残し、0から「初回も不可能」「初回だけ合法」のどちらも断定しません。
- 反例と到達例には `sample` と検証器に対応する証拠が必要です。独自版の `trace` は `sample + 1` 行、各行の信号集合は同一です。フォークの `vcd` はレポートのディレクトリ基準の `work/<top>.<id>.vcd` と照合し、空ファイルも検出します。サンプル番号から物理時刻を作りません。
- 独自版のレポートに `signals` がなければ、`trace` の値はすべて整数の0か1です。`signals` があれば、各行の信号はその一覧と一致します。ただし、`large_memories` にあるメモリーの語は、トレースになくてもかまいません。1ビットの信号の値は整数の0か1のままで、複数ビットの信号の値は `width` 桁の2進数の文字列です。宣言の左端のビットが先頭です。`inout` ポートのうち設計自身が駆動するビットは `z` で、1ビットのポートでも文字列です。`signals` の各信号には `signed` と、`abs(left - right) + 1` に等しい `width` が必要です。満たさなければ、そのレポートの証拠をすべて未確認とします。
- 独自版のレポートの `skipped`、`free`、`stable`、`periods`、`imported`、`incomplete`、`combinational`、`delays` は、判定の対象外のものと、仮定のほかに判定が前提とするものを表します。応答では `conditions` に入り、すべての判定と一緒に表示します。想定外の形の項目には `CONDITION_UNREADABLE`、リーダーが知らない項目には `UNKNOWN_ENTRY` の警告を付けます。省くと、判定の範囲が実際より広く見えるためです。この警告は **Runs**、各判定の詳細、比較に表示します。対象ごとの項目や、その `reset_pulses`、`unknown_reads`、`simulation_ends` の中に知らない項目があれば、その対象に `UNKNOWN_ENTRY` を付けます。`unlabelled` からは、ラベルのないプロパティの位置を `place` に入れます。記録どおりに表示するだけで、ファイルは開きません。
- `trace` に付く `reset_pulses`、`unknown_reads`、`high_clocks`、`may_be_canceled`、`balanced_clocks`、`simulation_ends` は証拠の一部です。`unknown_reads` の各項目は、[リーダー](../service/kirimasim_reader/formal.py)が知っている種類のうち、ちょうど1つを持ちます。不正な項目があれば、その証拠を未確認とします。`reason`、`checked_samples`、`antecedent`、`clock`、`clocks`、`stop_reason` は探索の説明です。想定外の形なら省き、判定と証拠は残します。`clocks` は、1つでも読めない項目があれば全体を省きます。空の `clocks` は、クロックのない設計を表します。`BOUNDED_SAFE` の `antecedent` が `NOT_REACHED` なら `ANTECEDENT_NOT_REACHED`、`REACHED` でも `NOT_REACHED` でもなければ `ANTECEDENT_UNDECIDED` を付けます。
- `signals` と合わせて1回の応答で 512 KiB を超えるトレースは省き、`TRACE_OMITTED` を付けます。判定とサンプルは残し、証拠を未確認とは扱いません。
- 証拠の欠落、行数違い、別対象の参照は該当項目に「証拠未確認」と理由を表示します。生の判定と他の正常な項目を残し、問題の証拠への移動と再生を止めます。形式検査だけで遷移や違反を検算済みとはしません。
- 独自版の `NOT_REACHED` とフォークの `INCONCLUSIVE` の原文を保存します。両方とも到達不能の証明には使えません。各検証器の出力を任意に `PROVEN` や `UNREACHABLE` に変換しません。
- 2つのフォーマル結果を同一条件での検証として比較するには、展開条件、初期値、仮定、`conditions`、対象、サンプルの範囲の一致が必要です。BMC の未決着と別方式の到達は両立し得ます。独立した検算や再生を行ったという表示には、その記録が必要です。

### IO-04 UNR

U0 の入力は `scan` の実行ディレクトリです。`report.json` 単独では完了と判定しません。`manifest.json` がない場合と `complete=false` は未完了です。`schema=kirimasim-unr.manifest/1`、`complete=true`、`command=scan` を確認し、`outputs` は次の3つの直下ファイルが各1回ずつであることを確認します。SHA-256 を計算した生バイト列をそのまま解析します。完了宣言後の欠落、重複、差し替え、ハッシュや内容の不一致は不整合です。未完了・不整合のどちらも統合表示しません。

![scan の実行ディレクトリを開くときに順に行う検査。1：manifest.json があり complete=true であること。そうでなければ未完了。2：manifest の schema が kirimasim-unr.manifest/1、command=scan で、outputs に points.json、report.json、review-candidates.json が直下に1回ずつあること。3：生のバイト列の SHA-256 が一致し、そのバイト列をそのまま解析すること。4：各ファイルの schema、report.mode=scan、ID の重複なし、results の ID による結合、分類ごとの件数を selected と照合。5：MAPPING_ERROR があれば2、なければ NO_ATTEMPT か UNSUPPORTED があれば4、それ以外は0という終了値に manifest と report が一致すること。手順2〜5で失敗すれば不整合。未完了と不整合は他の結果と統合表示しない。完了して整合した出力は、終了値が2や4でも全行を表示する。欠けたカウンターは不明のままで、U0 のレビュー候補は0件。](diagrams/unr-scan-check.ja.svg)

| ファイル | schema | 主な検査 |
|---|---|---|
| `points.json` | `kirimasim-unr.points/1` | 点 ID、`name`、`label`、`source.plan` と `source.coverage`、`counters`、各キーと警告 |
| `report.json` | `kirimasim-unr.report/1` | `results` を ID で結合。抽出分類と判定の件数がそれぞれ `selected` と一致し、対象 ID の集合と各点の分類も一致 |
| `review-candidates.json` | `kirimasim-unr.review/1` | U0 の `candidates` は空。候補と承認を混同しない |

`report.mode=scan` を確認し、ID の重複を検出してから各行を照合します。`scan_counts` と `verdict_counts` は分類ごとに再集計します。`points[].reason` と `results[].reason` は意味が異なります。たとえば通常の未達では前者が `null`、後者が `SCAN_ONLY` です。

| `scan` | 意味 | `results[].verdict` | `results[].reason` |
|---|---|---|---|
| `HIT` | 非空虚な成功あり | `NOT_RUN` | `SCAN_ONLY` |
| `MISS` | 試行あり、成功0。空虚な成功のみなら警告を表示 | `NOT_RUN` | `SCAN_ONLY` |
| `NO_ATTEMPT` | 試行0。クロックや無効化条件を確認 | `NOT_RUN` | `NO_ATTEMPT` |
| `UNSUPPORTED` | U0 の対象外。例は cover sequence | `UNSUPPORTED` | `UNSUPPORTED_KIND` |
| `MAPPING_ERROR` | 測定点の照合失敗 | `MAPPING_ERROR` | `NOT_FOUND`、`SOURCE_MISMATCH` など |

**完了と終了値を分けます。** `MAPPING_ERROR` が1件でもあれば2、なければ `NO_ATTEMPT` または `UNSUPPORTED` があれば4、それ以外は0です。manifest と report の `exit_code` をこの順で照合します。2や4でも整合する完了出力なら全行を表示します。入力不備で完了出力がない場合は診断だけを示します。行の照合失敗と出力ファイル自体の不整合を区別します。

| 順 | 条件 | 終了値 |
|---|---|---:|
| 1 | `MAPPING_ERROR` の点が1件以上ある | 2 |
| 2 | それ以外で、`NO_ATTEMPT` か `UNSUPPORTED` の点が1件以上ある | 4 |
| 3 | それ以外（すべての点が `HIT` か `MISS`） | 0 |

対応する行がないときは `source.coverage`、`counters`、`point_key`、`run_key` が `null` になり得ます。回数を0に補いません。`SOURCE_FILE_NUMBER_CHANGED`、`VACUOUS_SUCCESSES_ONLY`、`SOURCE_CHANGE_NOT_DETECTABLE` 等を残します。`scan` 時点の入力ハッシュはシミュレーション時点の RTL の同一性を保証しません。

U0 は `cover-sequence` に対応する行があっても `UNSUPPORTED` と記録します。このときのカウンターは `attempts` と `matches` です。1試行に複数回の一致があり得ますが、試行0回なら一致も0回です。`points.json` の測定点ごとの警告を残し、`report.json` にもある警告コードは1回だけ表示します。

**analyze（U1）**　読取サービスは、U1a（InFormal 連携）と U1b（独自版との比較）の保存済みの `analyze` の出力も開きます。拡張機能が `analyze` を起動することはありません。上の検査を、次の違いを除いてそのまま適用します。リポジトリに [cover property の例](example/analyze/report.json)と[分岐と行の例](example/analyze-code/report.json)を同梱しています。

| 項目 | `command=analyze` の規則 |
|---|---|
| ファイル | `outputs` には、直下の3ファイルと、証拠の各ファイルを出力先からの相対パスで列挙する |
| 判定 | `HIT` は `NOT_RUN / ALREADY_HIT`。`MISS` は発行元の判定と理由を保ち、`NOT_RUN` にはならない。`REACHABLE` には `witness=REPLAYED` の検証器が必要 |
| 終了値 | 3、2、4、0 の順で、どれかの点に当てはまる最初の値。`DISAGREEMENT` と `ERROR` は 3、`INCONSISTENT` と `MAPPING_ERROR` は 2、`INCONCLUSIVE`・`UNSUPPORTED`・`NO_ATTEMPT` は 4。これより悪い値になるのは、別の検証器についての `notices` を持つ点がある場合だけ |
| 再生 | [MAP-03](#5-ソース信号時間の対応)のとおり確認する。証拠のファイルのハッシュも含めて確認できないものがあれば、その再生では時刻を出さず、点に `REPLAY_UNVERIFIED` と検証器、理由を示す。判定と、ほかの再生は残す |
| 証明（U2） | `UNREACHABLE` の点かレビュー候補を含む出力は、条件と根拠をまだ表示できないため `UNSUPPORTED_SCHEMA` で拒否する |

**コードカバレッジの点**　`scan` と `analyze` は、種類が `line`、`branch`、`toggle`、`expression`、`fsm` の点も受け付けます。読取サービスは次のとおり検査します。[拡張機能自身のスキャン](#3-cli-起動の仕様案)の対象は、これまでどおりコードカバレッジのない実行だけです。

| 欄 | コードカバレッジの点の規則 |
|---|---|
| `name`、`label` | インスタンスのパスと `null` |
| `ordinal`、`arm` | どちらも必須。意味は [IO-05](#io-05-階層とカバレッジ)と同じ |
| `counters` | `count` だけ。`HIT` なら1以上、`MISS` なら0。`NO_ATTEMPT` はない |
| 未計測か対応する行のない点 | `counters` は `null` で、分類は `UNSUPPORTED` か `MAPPING_ERROR` |
| 結果の `generated_target` | kirimasim-unr が探索のために DUT の複製へ加えた cover のラベルと条件。検証器のレポートと `check.json` はこのラベルを使う。再生では、この cover のない DUT を動かす |

U0 が未達と報告しただけで除外候補を作ることはありません。

### IO-05 階層とカバレッジ

[保存した inspect 出力](example/design.json)を開くと `results.open` は `kind=design` を返します。`results.list` で `view=design` を指定し、`filter={}` で全件をファイル順に、`{"parent":""}` で最上位のインスタンスを、`{"parent":"p1"}` で項目 `p1` の直下の子を取得します。このフィルターは単独で使います。親はファイルにある最も近い祖先です。インスタンス一覧にない generate スコープを子の表示名に残し、完全パスは `name` に保持します。幅、範囲の両端、定義の行番号は10進文字列で返します。単独の保存ファイルからはソースの同一性を確認できないため、位置は文字だけで示します。

**0.7.1 のインスタンス詳細**　`parentPath` があれば直上の親インスタンスを示し、`parentExported` はその親がファイルに含まれるかを示します。部分出力では出力対象外の親も詳細に残し、行はファイル内で最も近い祖先の下、祖先がなければルートに置きます。全階層の `--depth=all` 実行では、名前のある親がすべて含まれる必要があります。ファイル内で親子関係が矛盾すれば `INTEGRITY_ERROR` になります。親情報のない旧ファイルは従来の表示を維持します。エスケープ名の終端の空白も含め、完全な名前を照合します。

文字列パラメーターでは表示用の `value` と、1 バイトあたり小文字の 16 進数 2 桁の `valueHex` があればその値も保持します。元のバイト列には `valueHex` の全体を使います。0.7.1 の出力でこの項目がない場合は表示値を UTF-8 に符号化します。古いファイルでは[文字列の例](example/byte-demo.json)で示した違いを復元できないことがあります。

`parent` で絞り込んだ場合、`total` は出力された設計全体の件数、`matched` はルートまたは指定した親の直下の子の件数です。読み込んだルートの件数は `matched`、各インスタンスの直下で読み込んだ子の件数はその行の `children` を分母に表示します。どちらも現在のビューで対応する親のページだけを数えます。

**大きなインスタンス（T13・T40）**　設計の詳細が1フレームの上限 1 MiB を超えた場合、拡張機能は同じ `runId`、`itemId` に `designBlock=true` とバイト単位の `offset=0` を付けて `results.detail` を再要求します。この4項目だけを使います。応答には両 ID、`origin` と、`path`、`size`、`sha256`、`offset`、`next`、`base64` を含む `designBlock` が入ります。パスは設計ファイルを指します。バイト数と SHA-256 の対象は、両 ID を含む通常の詳細応答の `result` 全体を UTF-8 にした JSON です。`next` が `null` になるまで次のブロックを取得します。各ブロックは base64 変換前で最大 512 KiB です。拡張機能は両 ID、パス、オフセット、全体のサイズとハッシュを照合してから、結合したバイト列をデコードします。1つのパラメーターが複数ブロックにまたがっても構いません。

読取サービスが転送中に保持する変換済みデータは、開いた設計ごとに最大1インスタンス分です。どのブロックも読込済みの設計から再構成できます。最初と最後のブロックおよび再構成時に、設計と関連する実行記録のハッシュを照合します。リンク先とファイルの識別情報や更新時刻は各ブロックで確認し、ハッシュの照合後にも確認します。変更を検出すると `changed` を返し、ブロックは返しません。RTL は読みません。ファイルサイズ上限の超過や時間切れでは分割取得を開始しません。

**設計解析の出力（T13・T32）**　実行サービスは `inspect` の標準出力を `design.json` に書き込みながらハッシュを計算します。終了を確認すると、リンクをたどらずにファイルを読み、解析前に SHA-256 を照合します。読めない場合や内容が違う場合は、最終状態と `completion.json` に `designChanged=true` を記録します。リーダーは終了値とログを残し、設計へのリンクを表示しません。サイズ上限で出力を途中で打ち切った場合は `truncated` に `design.json` を記録します。どちらの場合も、このファイルに基づく結果のパス、ハッシュ、ツールの版、ソースの照合結果は認めません。標準出力との照合は新しい実行が対象で、以前の実行にさかのぼって確認することはできません。

**定義のプレビュー（UI-04）**　解析成功後、実行サービスは選択した入力をすべて起動直前の SHA-256 と再度照合し、`completion.json` に `sourcesVerified` を記録します。**最初のエラー** と同様に、ファイルの識別情報、サイズ、時刻も照合します。同じ内容のファイルへの差し替えでも移動が無効になることがあります。選択していない include ファイルの同一性は確認できず、照合の合間の一時的な変更をすべて検出できるわけではありません。

リンクを含まない `runs/<id>/design.json` では、読取サービスが同じディレクトリの `request.json` と `completion.json` を検査してから移動先を提示します。inspect が成功し、`sourcesVerified=true` で、リクエストと結果のハッシュ、作業ディレクトリ、トップ、引数の順序と内容が一致することが条件です。定義行が正の値で `location.file` が選択した入力と完全に一致すれば、一覧の項目に `path`、`line`、`sha256` を含む `definitionSource` が付きます。結果を開くときと一覧取得時には RTL を読みません。対応情報がない場合や矛盾する場合も階層は読めます。

**ソースへ移動** では、`results.detail` に `runId`、`itemId`、`definition=true`、0から始まるバイト位置 `offset` を指定します。読取サービスは記録済みの項目から対象を決めます。設計と実行記録を再検査し、リンクをたどらずに RTL を開き、入力のハッシュと照合します。[`` `line `` 指示子の規則](#5-ソース信号時間の対応)も適用します。応答の `definitionSource` はログのブロック形式に1始まりの `line` を追加したものです。各ブロックは最大512 KiB で、ファイルサイズの上限も適用します。拡張機能は結合後の SHA-256 を検査し、UTF-8 のテキストを読み取り専用タブで指定行に開きます。項目の失効、未保存の編集、ファイル変更、切断によって移動は無効になります。URI だけでタブを開き直しても RTL は要求しません。

ソースと実行ログのプレビューでは、読取のたびに、元のファイル記述子を開いたまま、記録されたパスをリンクをたどらずに再度開きます。ファイルの識別情報、サイズ、更新時刻、状態変更時刻を照合し、不一致ならプレビューの内容を返さず `STALE_REFERENCE` を返します。`LIMIT_EXCEEDED` に選択したソースのパスがある場合は、その実行のソースプレビューと診断を無効にします。パスを伴わない通信フレームの上限超過では両方を残します。

`kirimasim.introspect/1` は `inspect` の標準出力から取得します。P8 M1 の静的情報に限ります。インスタンスの完全パス、ポートの宣言順と方向、型の `packed`・`unpacked`、範囲の `left`・`right`、値と型のパラメーターおよび上書き元を保持します。幅16の `[31:16]` を `[15:0]` と表示しません。エスケープ識別子の内部のドットや角括弧を階層区切りに使いません。

`kind=multi` のポートは `parts` の順序とポート内のインデックスを保持します。同じ信号の繰り返しや部分選択もそれぞれ数えます。ポート全体と全構成要素で `size` または `type.size` に幅の記録があれば、構成要素の幅の合計をポート幅と照合します。不一致はそのポートの `parts` で `INTEGRITY_ERROR` とします。どちらのフィールドにも幅がないものがあれば合計の照合を省き、欠けた幅は補いません。

空ポートも元の `index` に残し、interface ポートや空ポートにビット幅や方向を補いません。スカラーと `[0:0]`、多次元の各境界を区別します。パラメーターは `override` の区別と `value.bin` の幅、X/Z を保持します。`dec` がない値を0として表示しません。

整数パラメーターの `value.dec` は省略可能な10進文字列です。出力には符号の有無が記録されないため、読取サービスは `value.bin` を符号なしで読んだ値と、記録された幅の2の補数で読んだ値のどちらも受け入れます。どちらにも合わない場合や X/Z を含むビット列に10進値がある場合は `value.dec` で `INTEGRITY_ERROR` を返します。10進値の先頭のゼロは照合時に除き、両方の原文を保持します。桁数が Python の整数変換上限の既定値（4,300桁）またはそれより低い設定値を超えると、数値全体の照合を省いて `value.decimalUnchecked=true` を返し、拡張機能は10進値が未確認であることを表示します。

`kirimasim.coverage/1` は機能カバレッジとコード計測を分けて読みます。V0 では `definitions=functional-1` の `directives` を読み、V1 で bin とコード計測へ広げます。中断した実行の計測値は「途中まで」と明記します。

`definitions` が `functional-1` の場合、生成されたインスタンスごとに `items` で宣言したすべての coverpoint と cross が必要です。各項目の通常の bin には、ヒット数が0のものも含め、0から始まる連番で `bins` 個分の行が必要です。その後に default bin が連番で続きます。通常の bin が0個の項目は、default bin があっても `unmeasured` の行が必要です。行の順序は問いません。default bin の総数はファイルに記録されないため、この検査だけでは末尾の default bin の欠落は検出できません。

行の欠落を検出した場合、単体で開く操作と U0 スキャンの事前確認では、ハッシュが一致していても `INTEGRITY_ERROR` になります。シミュレーション結果から開いた場合は `COVERAGE_UNREADABLE` を報告し、該当ファイルだけを `unreadable` にします。そのファイルの計測値は一覧と集計から除外します。

`line`、`branch`、`toggle`、`expression`、`fsm` から 1 種類以上をこの順で重複なく選びます。最後が行か分岐なら `code.definitions` は `code-1`、トグルなら `code-2`、式なら `code-3`、FSM なら `code-4` です。選択を `coverage[i].codeKinds` に保持します。ほかの行の番号は元のままです。

| 種類 | [control-coverage.json](example/control-coverage.json) など 0.7.1 の `arm` の意味 |
|---|---|
| `toggle` | `rise@i` と `fall@i` は、ビット i が 0 から 1、1 から 0 に変わった回数。ビット 0 は最下位ビット。位置は宣言。未計測の信号の arm は空で、理由は `automatic`、`unpacked`、`non-integral`、`no-storage`、`no-instance` のどれか |
| `expression` | `true@i`、`false@i`、`true-masked@i`、`false-masked@i`、`unknown@i`、`skipped@i` の i は 0 始まりの項番号。定数の項は項番号だけを持ち、理由は `constant`。位置は式全体の先頭。MC/DC は推定しない |
| `fsm` | `state@v`、`arc@v-w` の状態値は任意幅の符号なし 10 進表記。`state@unknown`、`state@other`、`arc@other` も区別する。位置はレジスターの宣言。値を保持している間は状態も遷移も加算しない |

4 種類の定義すべてで、インスタンスとソース位置の3要素が同じ分岐では、計測済みと未計測の行を合わせると `ordinal` は0からの連番になります。行の順序は問いません。計測済みの行と、理由別に分けた未計測の行をそれぞれ検査します。`true` と `false` は対になり、`case` には0からの10進連番と、暗黙の場合を含む `default` があります。同じマクロ呼び出し位置に複数の分岐がある場合、項目0の出現回数は `default` 以下で、以降の項目も直前の項目の回数以下です。ループは `arm` が空で計測値がありません。インスタンス外の行はパスが空で、理由が `no-instance` です。分岐全体が欠落しても、欠番や対の不整合が残らない場合はこの検査で検出できません。

**信号**　宣言した信号の行は、`rise@0`、`fall@0`、`rise@1` のように続きます。読取サービスは、これを1つの項目にまとめて、専用の一覧 `view=toggle` に入れます。この一覧は、該当する行がファイルにあるときだけ `viewCounts` に現れます。同じマクロ呼び出しの位置に複数の信号があってもかまいません。番号の欠落、対になる `fall` のない `rise`、ビットの順序の誤りがあれば、ファイル全体を除外します。

| 信号の欄 | 意味 |
|---|---|
| `ordinal` | 最初の行の番号。ビット i の立ち上がりは `ordinal + 2i` の行、立ち下がりはその次の行 |
| `width`、`rises`、`falls`、`both` | ビット数と、立ち上がったビット、立ち下がったビット、両方を記録したビットの数 |
| `status` | 全ビットが両方を記録していれば `covered`、変化がなければ `zero`、それ以外は `partial`。`unmeasured` には `reason` が付く |
| `results.detail` の `bits` | ビットごとの2つの回数（10進文字列）。16,384ビットを超える信号では、代わりに `bitsOmitted=true` を返す |

**インスタンス**　コードの測定点か信号があれば、`view=instances` にカバレッジファイルの各 `instance` を1件ずつ並べます。`counts` には、種別ごとに、到達、未到達、未計測の3つの数を入れます。数えるのはそのインスタンス自身の測定点だけです。`cover` は cover 文を表します。`toggle` はビットを数え、未計測の信号は1件とします。`status` は `covered`、`partial`、`zero`、`unmeasured` のどれかで、式の評価結果と FSM の状態は影響しません。ほかの項目を集計した一覧なので、`total` には含めません。

式と FSM も、同じ位置の未計測行を含めて序数が 0 から連続することを確認します。マクロによる項番号の重複を考慮し、各計測対象の項で必須の 4 種類の評価結果がそろうことを検査します。各 FSM には異なる状態が 2 個以上必要です。各遷移の始点と終点が状態一覧にあり、末尾に `arc@other` があることを確認します。任意の評価結果の欠落は回数だけでは判断できません。

このスキーマ内で `definitions` と `code.definitions` を個別に判定します。機能カバレッジの定義が未対応なら cover 文と bin を、コード計測の定義が未対応ならコードの測定点を除外します。`coverage[i].note` にはそのファイル内の未対応の定義名をすべて記載します。必須フィールドと対応済みの各欄の行は引き続き検査し、対応済みの行に不正があればファイル全体を除外します。

| 場所 | 意味と注意 |
|---|---|
| `directives` | `cover-property` の `attempts`、`successes`、`vacuous` は別の値です。`cover-sequence` の `matches` と混ぜません |
| `points` と `unmeasured` | `instance`・`point`・`bin` を識別し、kirimasim 0.7.5 以降が書く bin の `name` を `binName` に入れ、`hits` と `at_least`、未計測の理由を表示。default bin は達成率に含めない |
| `code.points` | `code-1`〜`code-4` の行・分岐・式・FSM。種別、インスタンス、ソース位置、`ordinal` で識別し、`arm` と `count` を表示 |
| `code.unmeasured` | `reason` を表示。実行回数ゼロの測定点と区別 |

[カバレッジの例](example/coverage.json)を開くと、`results.open` は独立した3つの一覧の件数を `viewCounts` に返します。トグルの計測値がある信号は4つ目、インスタンスは5つ目の一覧になります。`results.list` の `view=coverage` は cover 文だけ、`view=bins` は機能カバレッジの bin と未計測の項目、`view=code` は対応するコード計測値と未計測の箇所を返します。bin は UI-09 の対象外です。`filter.instance` に、bin では5個の数値からなる ID を空白なしの文字列（例 `[0,1,0,1,0]`）で、コードでは RTL のパスで指定します。default bin だけを持つ測定点で、default のヒットと通常の bin に対する `no-bins` が同時に記録される場合は両方を保持します。シミュレーション結果が中断・打ち切りやエラー終了を示すときは `coveragePartial` を true にします。カバレッジ単体から完了状態を推定しません。

拡張機能は `coveragePartial=true` の場合に、計測値の一覧、アクセシビリティ用のラベル、詳細、比較の選択画面と比較対象ごとの行で、途中までの計測値に `end.reason` を添えます。プロセスの終了コードにかかわらず、打ち切りやエラー終了が対象です。UI-09 では各比較対象が独自の計測状態を持ちます。短い表示名が重なる場合は、ワークスペースフォルダーからの相対パスと閲覧 ID で区別します。表示名や完了状態は測定点の対応判定に使いません。

`results.open` の応答では、`coverage` 配列に読み込んだファイルごとに最大2種類の集計を含めます。機能カバレッジの行があれば、`binCounts` に各 bin のしきい値を達成した通常の bin（`covered`）、未達の通常の bin（`below`）、default bin（`default`）、未計測の項目（`unmeasured`）の件数を入れます。`codeCounts` に選択した種別ごとのオブジェクトを入れます。各種別で回数が正（`executed`）、回数ゼロ（`zero`）、未計測の理由あり（`unmeasured`）の測定点を数えます。分岐の各方向、項の評価結果、状態、遷移、ビットごとの立ち上がりと立ち下がりを個別に数えます。未計測の信号は1件と数えます。

表示対象の種別 に測定点がなければ3項目の件数はすべて0です。`code` 欄がない場合や未対応の定義では `codeCounts` を省きます。計測値を非表示にしたファイルでは両方の集計を省きます。集計はファイル全体を対象とし、絞り込み、ページ送り、実行全体の `viewCounts` から独立しています。

旧版や計測無効時は `code` がなくても正常です。計測回数ゼロのコード測定点を UNR U0 の対象に変換しません。同一行の複数の文や分岐方向を潰しません。64ビットのカウンターは Python で整数として読み、画面には10進文字列で渡します。

### IO-06 回帰テスト

実行ディレクトリの次の2ファイルを組にします。`summary.md`、`junit.xml`、個別ログは補助資料です。

- `regression.json`（`kirimasim-regress.regression/1`）の `finished`、`interrupted`、`cleanup_error`、計画の `digest`、選択範囲を確認します。中断・後始末失敗・未完了・完了情報欠落を区別します。選択実行や再実行は対象範囲を示します。
- `results.jsonl`（各行 `kirimasim-regress.results/1`）は `kind, item, test, seed, attempt` の組で識別し、build と test を分けます。`attempt` は1以上です。同じ組の重複や壊れた行は行番号を示し、正常行だけを「一部のみ読込」として表示します。`known=true` の fail は既知の失敗、`class="not run"` かつ理由が `skipped:` で始まるものはスキップです。

ディレクトリと各ファイルのどこから開いても、実行ディレクトリを解決してから所定の2ファイルをシンボリックリンクをたどらずに開きます。片方でもリンクなら `REFUSED` を返します。`regression.json` を直接選択した場合はスキーマ判定時に解析した内容と SHA-256 を再利用し、1回の読込要求で各ファイルを最大1回だけ読みます。ディレクトリ自体へのリンクはワークスペースのルート内に解決できれば使用できます。

回帰テストの登録前にディレクトリのリンク先と両ファイルを再確認します。ファイルの中身を読み直さずに、デバイス番号、inode 番号、サイズ、更新時刻、状態変更時刻を照合します。照合結果が一致しない場合、リンク先が変わった場合、解析中に初めて `results.jsonl` が作成された場合は、再試行可能な `STALE_REFERENCE` を返します。試行ログを要求された場合は、ログを読む前に両ファイルのハッシュを照合し、読んだ後にリンク先と両ファイルのメタデータを再確認します。入力が変わっていれば `results.detail` は `changed` を返し、ログの表示を止めます。この検査では、すべてのファイルが同じ時点の状態であることまでは保証できません。

未完了で行がまだない状態と、完了宣言後に結果が欠けた状態を区別します。読み取れた全行が pass でも、計画の全件合格とは表示しません。合否の再評価、Excel 再生成、カバレッジ除外の適用は回帰ツールの責務です。

完了に関する3項目がそろっていれば、`finished=false` は中断や後処理失敗の表示と併せて「未完了」と示します。`finished=true` と `interrupted=true` または `cleanup_error=true` が同時に記録されている場合は、矛盾とその原因を表示します。受理した試行は引き続き表示します。

受理した `wave=true` のテストごとに、同じ `(item, test, seed)` で `attempt` が小さい `wave=false` のテストが受理されているか確認します。ファイル内の順序は問いません。該当するテストがなければ、一覧の行、試行の詳細、要求された `log` オブジェクトに `originalMissing=true` を付けます。1件以上あれば `results.open` の `rerunsWithoutOriginal` に該当する診断再実行の件数を返します。記録された判定、ログの検査、選択対象の集計は維持します。元の試行の欠落だけでは `partial` は立たず、`finished` も変わりません。

行には、ランナーが記録した値も入ることがあります。これらを判定したのは発行元です。リーダーは記録された語のまま `results.detail` に加え、判定し直しません。

| 行の項目 | 詳細での扱い |
| --- | --- |
| `measurements` | `manifest`、`error`、`observations`。各件は `name`、`unit`、`value`、`status`、`detail` を持ち、規則があれば `rule` に `unit` と `min`、`max`、`target`、`tolerance` を入れる。値と限界値は10進数の文字列のまま |
| `formal` | `manifest`、`error`、`tools`、`observations`。各件は `name`、`kind`、`mode`、`status`、`depth`、`engine`、`seconds`、`trace`、`replay`、`verdict`、`detail` を持ち、規則があれば `rule` に `expect` と `min_depth` を入れる。数値は10進数の文字列で渡す |
| `simulator`、`simulator_version`、`design_fingerprint`、`experiment_error` | 記録のまま。何を実行したか、または分からない理由 |
| `params`、`inputs` | パラメーターは文字列で、設定ファイルは `path` と `sha256` で渡す |
| `start`、`end`、`waveform` | 記録のまま |

どれも任意の項目で、欠けているか null なら何も加えません。形式が想定と違う項目と、`observations` を除いて 64 KiB を超える項目は省き、行と詳細に `FIELD_OMITTED` を付けます。判定はこれらの項目に依存しないため、試行の判定は残します。`measurements` と `formal` のそれぞれで返す `observations` は最大500件、合計 256 KiB までです。`fail` と `error` のものを優先し、省いた件数を `omitted` に示します。回帰テストの入力が変わった後は、測定値、検査、波形を返しません。

詳細の `waveforms` には、記録された `waveform` と、フォーマル検査の `trace` を並べます。`trace` は、試行のディレクトリの `out/` を基準とする名前です。対象は、そのディレクトリより下にある VCD、FST、GHW だけで、ディレクトリがその試行だけのものである場合に限ります。`results.list` は件数を返します。回帰テストの記録にはハッシュがないため、`results.waveform` の `sha256` は null です。ほかの波形は[要求されたとき](#試行のファイル)に探します。

`regression.json` に `plan.file` があれば、概要に `planFile` として返します。書かれたとおりに表示するだけで、ファイルは開きません。`runs/<id>/regression` にある回帰テストの行には、その最後の部分と、選んだテストとタグを表示します。

再実行では `replay.plan_digest` と `plan.digest` の一致を確認します。`replay.attempts` の各要素は `(item, test, seed)` の組を1つ選択します。seed の null と0は区別します。選択が重複していれば `INTEGRITY_ERROR` を返します。対象外のテスト行は行番号付きの `REPLAY_MISMATCH` として除外し、ビルドと有効な再試行は残します。`results.open` の概要では、選択数を `replay.attempts`、受理したテスト行が1行以上ある対象数を `replay.matched` に返します。対象の結果が不足しているという警告は `finished=true` の場合だけ表示します。`partial` は除外した行がある場合だけ真になります。

[同梱例](example/regression)、[測定値とフォーマル検査を含む例](example/regression-evidence)、[診断再実行の波形を含む例](example/attempt/nightly)は `kind=regression`、`view=regression` で開きます。`filter.kind` で `build` または `test` を指定できます。各行に1から始まる JSONL の行番号を保持します。識別子が重複する試行はすべて除外します。除外した行を全件数え、警告を最大50件返します。`partial` は読取状況を表し、実行の完了状態や選択範囲と区別します。完了記録そのものがない場合は組が不完全です。記録はあっても完了フラグが欠けていれば完了状態は不明です。`finished=true` で結果ファイルが存在しないか空なら `INCOMPLETE` です。最初の結果を待つ間も両ファイルのパスを監視します。

**kirimasim-uvm-template のディレクトリ。** `dv.py regress` は、`sim`、`evidence`、`formal` の各部分と並べて `summary.json`（`kirimasim-uvm-template.regression/1`）を書きます。各部分は、上で説明した回帰テストです。ディレクトリと `summary.json` のどちらを開いても、同じ `kind=regression` の結果になります。

| `results.open` の項目 | 内容 |
| --- | --- |
| `template` | `summary.json` の `run`、`date`、`commit`、`changed`、`tools`、`masterSeed`、`partial` と、`items` にある項目ごとの判定。記録のまま渡す。ここでの `partial` はテンプレートの用語。`simulations`、`formal`、`coverage` も、あれば渡す。`sync_random` は `syncRandom` として渡す。シンクロナイザーの段数のランダム化を指定したシミュレーションの数 `requested` と、段数を記録した数 `active` を持つ。`coverage` はビルドごとに `runs` を持ち、`shares` に種類ごとの到達数と全数を持つ |
| `parts` | 読めた部分ごとの概要。`name`、`total`、`counts`、完了に関する項目、計画のダイジェストを持つ。診断再実行があれば、その数を `reruns` に持つ |
| `counts`、`total` | すべての部分を合わせた試行の数 |

行と詳細には `part` があり、`origin` はその名前で始まります。`filter.part` で部分を1つ選べます。ログ、波形、共通のディレクトリは、部分の中で解決します。別の部分の試行であっても、同じログを共有することは認めません。

根拠は各部分の結果で、集計によって変わることはありません。リーダーは `tags`、`start`、`end`、`jobs`、`results`、`master_seed` を比べ、違いごとに `SUMMARY_MISMATCH` を返し、`recorded` と `found` に両方の値を入れます。`jobs` と `results` は、`wave` でない行を数えて比べます。`dv.py regress --wave-rerun` は不合格のジョブをもう一度実行しますが、判定は1回目のものが残るためです。除外した行がある部分では、この2つを比べません。項目の判定と、`simulations`、`formal`、`coverage`、`syncRandom` の数値は行から導けないため、照合せずに表示します。

不合格の試行の `results.detail` は、`failures` のうち部分・項目・テスト・seed が同じものから、失敗したシミュレーションごとの `run`、`reason`、`again` を `failedRuns` に返します。`failures` は1回目の実行を指すため、診断再実行には付けません。`simulations`、`formal`、`coverage`、`sync_random`、`failures` の形式が想定と違うか、200 件（`failures` では1つのジョブのシミュレーションの数）を超えるときは、その項目だけを省き、警告 `FIGURE_OMITTED` を返します。`seeds` と `failures[].rerun` は、同じ事実が行にあるため返しません。

`summary.json` にあるのに存在しない部分は `PART_MISSING`、読めない部分は `PART_UNREADABLE` とし、`reason` に理由のコードを入れます。残りの部分は開き、存在しない部分のファイルも監視します。記載がないのに存在する部分は `PART_NOT_LISTED` とします。読める部分が1つもなければ、最初のエラーを返します。部分の名前は英数字と `_`、`-` だけの64文字以内、数は最大16です。[例](example/uvm-regression)には3つの部分があります。

`kirimasim-regress.results/1` のオブジェクトを厳密に解析できた場合、試行を識別する5項目を判定などの他の項目と独立に検査します。5項目がすべて有効で同じ試行を指す行が複数あれば、順序を問わず該当行をすべて除外します。`DUPLICATE_ATTEMPT` は最初の行番号を `firstLine`、重複した行番号を `line` に示します。同じ行に不正な項目の警告も出ることがあります。警告の上限に達した後も、`rejected` には除外した行を1行につき1件として数えます。

このオブジェクトの `directory` が有効な相対パスなら、識別項目や結果が不正でもディレクトリの重複検査に含めます。解析できない行や未対応のスキーマからは、試行の識別情報もディレクトリも取得しません。

試行の `directory` が正規化された相対パスで、ほかの試行と重複しなければ、`results.list` は `hasLog=true` と `directory/output.log` のワークスペースフォルダーからの相対パス `logPath` を返します。これは記録された場所を示します。ファイルが読めるかどうかはプレビュー要求時に確認します。ディレクトリが無効または複数の試行で共通なら、判定は残して `hasLog=false` と `logUnavailable=true` を返します。`directory` が null の場合は単にログなしとして扱います。

Unicode のケースフォールディングと NFD 正規化で一致するディレクトリ名については、シンボリックリンクをたどらず、存在する各ディレクトリのデバイス番号と inode 番号を比較します。両方の番号が一致した場合だけ同じディレクトリとして扱います。読込後にディレクトリが作成される場合に備え、プレビュー直前にも照合します。この照合ではログを読みません。

試行ログのプレビューでは `results.detail` に `log=true` と既存の実行 ID・項目 ID を渡します。サービスは入力の組を再検査し、シンボリックリンクをたどらずに記録されたログだけを開きます。ファイル全体のサイズを検査し、先頭 96 KiB までを読みます。テキストを返す前に、リンクをたどらず同じパスを開き直し、デバイス番号、inode 番号、サイズ、更新時刻、状態変更時刻を比較します。違いがあれば `STALE_REFERENCE` を返します。2回目に読むのはメタデータだけです。この検査はファイルシステムの時刻精度に依存し、ログの来歴は証明できません。応答には `path`、UTF-8 テキストの `text`、末尾を省略したかを示す `truncated` が入ります。上限で途中までしか読めない文字は省きます。`name` を渡すと、[一覧にあるファイル](#試行のファイル)から別のログを選べます。それ以外のパスは拒否し、コマンドは受け取りません。記録された環境変数を応答に含めません。

選択したログに複数のハードリンクがある場合、先頭部分を読む前後にデバイス番号と inode 番号を照合します。検査済みの回帰テストの入力2ファイルのいずれかと一致すれば `logConflict="input"`、記録された別のディレクトリの同じ名前のログと一致すれば `logConflict="attempt"` を付けて `REFUSED` を返します。除外した行に記録された有効なディレクトリ名も照合対象です。他のログはメタデータだけを検査し、シンボリックリンクはたどりません。無関係な別名のハードリンクや内容が同じ独立したコピーがあってもプレビューできます。

拡張機能は表示前に実行 ID、項目 ID、応答のパスを照合します。プレビューには JSONL の行番号を表示し、出力元がログのダイジェストを記録していないため来歴未確認と明記します。ログのプレビューは明示的に選んで開いたときだけ有効です。ファイルの変更や未保存の編集があると、そのログのプレビューが失効します。回帰テストの入力2ファイルのどちらかが変わると、その回帰テストのプレビューはすべて失効します。

#### 試行のファイル

回帰テストの記録には、試行が残したファイルの一部の名前しかなく、ハッシュは1つもありません。[リーダー](../service/kirimasim_reader/attempt_files.py)は、要求されたときだけ、試行のディレクトリより下をリンクをたどらずに探します。ディレクトリはその試行だけのものでなければなりません。要求のたびに回帰テストの入力を再検査します。

| `results.detail` への指定 | 応答 |
| --- | --- |
| `files=true` | `files`。`logs` と `results` は試行のディレクトリからの相対パス。`logs` の先頭は `output.log`、`results` は `result.json` という名前のファイル。`waveforms` の各件は、回帰テストからの相対パス `path` を持ち、トレースなら `check`、同じ対象の診断再実行のものなら `attempt` も持つ。`partial=true` は、ファイルが1万件、または1種類の名前が200件を超え、一部を省いたことを示す |
| `log=true` と `name` | 上と同じ `log`。一覧にある名前を1つ選ぶ |
| `sources=true` | `sources`。最初のエラーが指しうるファイルの `path`、`line`、現在の `sha256` |
| `source=true`、`path`、`offset` | `attemptSource`。そのうち1つのファイルの一部分 |

**最初のエラーの位置。** 位置が対応している形式なら、行に `position=true` が付きます。調べる順序は `kirimasim-regress triage` と同じで、`first_error` の先頭にある `ファイル:行:`、`simulator_error` の `file` と `line`、`UVM_ERROR ファイル(行) @` か `UVM_FATAL ファイル(行) @` の順です。絶対パスはそのファイルを指します。シミュレーターの作業ディレクトリは記録されないため、相対パスは `out/`、試行のディレクトリ、ルートまでの各親ディレクトリ、計画のルートの順に試します。最後のものは、計画のスクリプトが動き始めるディレクトリです。当てはまるファイルがなければ `UNRESOLVED_SOURCE`、ルートの外のファイルが必要なら `REFUSED` を返します。`` `line `` 指示子を含むファイルは、[MAP-01](#5-ソース信号時間の対応) と同じく開きません。

**最初のエラーの時刻。** 試行の波形では、`results.waveform` が `focus` に `time`、`attempt`、`by` を返します。波形の tick で表せるときは `tick` も返します。

| `by` | 時刻の出所 |
| --- | --- |
| `simulator` | `simulator_error` の `time`、または `exit_code` が 0 でない `result.json` の `first_error` にある `time` |
| `uvm` | UVM メッセージの `@` の後の数。単位があればそのまま使う。なければシミュレーターの精度を単位とする数として読む。UVM が `%0t` で表示する値はこの形になる。`$timeformat` で別の単位を選び、単位の文字を付けないテストベンチでは時刻が正しくないため、確認画面に出所を示す |

VCD の時間の単位は `$timescale` から読みます。FST と GHW では、その名前の波形を挙げた `result.json` の精度を使います。単位が分からないか、時刻が tick の整数倍でなければ `tick` を省き、カーソルを動かしません。エラーを報告しなかった診断再実行では、元の試行の時刻を使い、`attempt` にその番号を示します。

**試行の結果ファイル。** 試行から開いた `result.json` は、通常の結果と同じ検査を受けます。拡張機能は、試行の表示名、判定、理由、JSONL の行番号を一緒に保持し、**Runs** に表示します。リーダーは2つの判定を統合しません。

**失敗した試行の再実行。** 概要の `result` に `regression.json` のパスと SHA-256 を入れます。`root` は、記録された `places.root` がワークスペースフォルダーの中にあるとき、その相対パスです。kirimasim-regress が `places` を記録するのは `84029e6` からです。`root` がなければ、拡張機能がフォルダーを尋ねます。`kirimasim-regress run --rerun` が選ぶ項目・テスト・seed で、`plan.json` があれば、行に `repeatable=true` を付けます。このツールが選ぶのは、試行 1 で、分類が `fail`、`error`、`timeout` のものと、`not run` で理由が `interrupted` から始まるものです。テンプレートの回帰テストの `evidence` の行には付けません。そのテストに統合済みのカバレッジを渡すのは `dv.py` だけだからです。実行については[4章](#4-拡張機能と-python-サービスの内部通信案)で説明します。

**`triage`、`diff`、`bisect` の出力。** [リーダー](../service/kirimasim_reader/analyses.py)は `kirimasim-regress.triage/1`、`kirimasim-regress.diff/1`、`kirimasim-regress.bisect/1` を、それぞれ独立した結果として開きます。`bisect.json` のあるディレクトリも開けます。リーダーはファイルの形式を検査し、書かれた内容をそのまま渡します。グループ分けや比較は行いません。

| `kind` | view | 行 | `INTEGRITY_ERROR` で拒否するもの |
| --- | --- | --- | --- |
| `triage` | `triage`、`failures` | グループ。1から始まる番号が `group`。失敗には、試行を識別する5項目と、属するグループの `group` がある | 失敗の数と違う `count`、重複したグループや失敗、グループに含まれない代表 |
| `diff` | `diff` | 変化した判定。`earlier` と `later` があり、試行がなければ null。`change` はリーダーが加える | 重複した試行、両方で同じ判定 |
| `diff` | `diffGoals` | カバレッジ目標。`kind`（`log`、`functional`、`code`）と名前、`earlier` と `later` がある。それぞれに `status`、`simulator`、`version` と数があり、目標がなければ null。ファイルの `origin` は `countedFrom` に入れる。`change` はリーダーが加える | どちらにもない目標、同じシミュレーターで重複した目標、未知の `kind` |
| `diff` | `diffReruns` | 診断再実行。どちら側かを `side`、その判定を `diagnostic`、最初の実行の判定を `primary` に示す。`status` は `disagrees` か `agrees` で、最初の実行がなければ `unpaired` | 重複した再実行、最初の実行がないのに判定が異なるとした再実行 |
| `bisect` | `bisect` | 試したコミット。`outcome` と `reason` がある | 重複または短縮したコミット、唯一の候補ではない「最初に失敗したコミット」、ディレクトリの外を指す試行 |

`change` は、今回の判定が fail、error、timeout で、以前が pass、skipped、not run、試行なしのどれかなら `newly failing` です。今回が pass で、以前が fail、error、timeout、既知の失敗のどれかなら `fixed` です。それ以外の組は `other` とします。`diff` は各テストの最初の実行だけを比べるので、リーダーは `attempt` を1とします。

カバレッジ目標の `change` は、記録された2つの状態の片方だけが `reached` のとき、`no longer reached` か `newly reached` です。両側のすべての欄が等しければ `unchanged` とします。それ以外の組は、片側に目標がない場合も含めて `other` です。数値を比べられるかどうかは kirimasim-regress が判定します。リーダーはその結果の `comparison` と `reasons` をそのまま渡し、判定をやり直しません。この判定は `required` の違いを見ません。そのためビューは、`required` が変わった目標の行にその値を示します。その変化だけで新しい状態を説明できるときは、良くなったとも悪くなったとも示しません。

**失敗から試行へ。** 概要は、`directory`、`commit`、`start`、`planDigest`、`resultsSha256` のうちファイルにあるもので回帰テストを示します。ファイルにあるパスは名前として扱い、開くことはありません。拡張機能は、同じルートで開いている回帰テストかその部分から、`resultsSha256` が等しいものを探します。見つかれば、`kind`、`item`、`test`、`seed`、`attempt` を `filter` に指定して試行を選びます。計画のダイジェストが同じでも、結果が違えば使いません。ハッシュのないファイルでは、開始時刻か計画のダイジェストが同じ回帰テストが1つだけ開いている場合に限り、そのことを知らせて試行を開きます。

## 3. CLI 起動の仕様案

下記は V1 で組み立てる引数の例です。`run-01`、`run-02` はそれぞれ新規の出力先です。記録済みの `args` は参照用です。再実行は対応する設定項目を検査して引数を組み立て直し、利用者の確認を経て新しい出力先を使います。別々のコマンドの例であり、一括実行スクリプトではありません。

```text
kirimasim --state=4 --top=tb --result=run-01/result.json --coverage=run-01/coverage.json --code-coverage=line,branch --wave=run-01/waves.vcd fsm.sv tb.sv +idle
kirimasim --state=4 --top=control --result=run-02/result.json --coverage=run-02/coverage.json --code-coverage=line,branch,expression,fsm ./control.sv
kirimasim inspect --top=tb fsm.sv tb.sv --depth=all --format=json
kirimasim-formal fsm 3 fsm.sv run-01/informal
kirimasim-formal-native fsm 3 fsm.sv run-01/native
kirimasim-unr scan docs/example/plan.json --out run-01/scan
```

最初の例では波形とコードカバレッジを取得し、2 番目の例では波形を出さず式と FSM も計測します。**どちらもコード計測を含むので、U0 の `scan` には別の実行が必要です。** 拡張機能の事前検査は `--wave` と `--code-coverage` をどちらも拒否します。kirimasim-unr も `--wave` を拒否します。新しい版は[コードカバレッジを受理します](https://github.com/kurochan001/kirimasim-unr/blob/a34e720897bd37dc67fb26634644b2dc38128abc/kirimasim_unr/coverage.py)が、拡張機能はまだ利用しません。元の `args` を書き換えたり、オプションを黙って落としたりしません。

最後の例には [UNR 例題の計画](https://github.com/kurochan001/kirimasim-unr/blob/ac8f5778eed5cabc7def1dc2d8830afb3d315c60/docs/example/plan.json) が指定する次の実行が必要です。UNR リポジトリ直下に新規の `runs/example` を用意し、出力が既にあれば停止します。

```text
kirimasim --state=4 --top=tb --coverage=runs/example/idle.json --result=runs/example/idle-result.json docs/example/fsm.sv docs/example/tb.sv +idle
```

U0 が受け付けるのは4値で `finish` まで完走し、エラーやアサーション失敗がない実行です。`assertion_failures=null` も対象外です。V0 の閲覧ではこれらの入力も理由付きで表示します。

U0 スキャンでは計画の所属するワークスペースフォルダーとその実行サービスを使います。ソースもそのフォルダーに属する必要があります。`runs/<id>/result.json` と `runs/<id>/coverage.json` の組と、同じ場所にある実行記録は、子フォルダーもワークスペースに追加されている場合でも元のプロジェクトの出力として扱います。両方の `<id>` は同じ32桁の小文字の16進数に限ります。確認時に結果と実行記録は読み取り専用です。

実行記録が片方でもあれば両方を要求し、要求と結果のハッシュ、作業ディレクトリ、引数、正常終了、選択したソースのハッシュを照合します。不一致や `sourcesVerified=false` の場合は起動しません。実行記録がある場合のみプレビューの `simulationRecords` に両記録のハッシュを、`simulationSourcesVerified` に終了時の照合の有無を返します。終了コードが 0 のシミュレーションでも終了時に選択した全ソースを再確認します。終了時の照合記録がない場合や両記録がない場合は、終了時の RTL が未確認と表示します。照合対象は明示的に選択したソースだけです。

V1 の U0 事前検査は計画内の参照を計画のディレクトリから解決し、相対パスの `--result` の末尾全体からシミュレーションの作業ディレクトリを復元します。参照はすべてリンクを経由せず同じワークスペースフォルダー内に収まる必要があります。トップ、ソース順、seed、唯一のカバレッジ出力は保存済みの結果と一致しなければなりません。kirimasim がパターンとして扱うソースが記録にあれば、`pattern` を付けて `REFUSED` を返します。U0 は `--top=`、`--result=`、`--coverage=`、任意の `--state=4`、`--seed=`、`--fail-on-error` を受け付けます。プラス引数は元の結果に残します。未対応のオプション名はまとめて表示し、値は転送しません。完走、レポートのカウンター、機能カバレッジの形式も検査します。計画の詳細な検査と対象の分類はスキャナーが行います。拡張機能は U0 で波形とコード計測のオプションを拒否します。

kirimasim 0.7.1 以降のカバレッジは、ファイル名の一覧を `sources` に持ちます。事前検査が受け付ける追加項目はこの配列だけです。各要素は、空文字列か、カバレッジのルートからの相対名でなければなりません。空の要素、`.`、`..` を含むパスは拒否します。並びは設計に従うため、記録された引数の順序とは異なる場合があります。同じ名前の重複や、インクルードされたファイルの名前もあり得ます。カバレッジ内のファイル番号には、すべて対応する要素が必要です。事前検査はこれらのファイルを開かず、計画とも照合しません。

このカバレッジのスキャンには kirimasim-unr [`c78d672`](https://github.com/kurochan001/kirimasim-unr/commit/c78d67236ace326afd115703ecf23e79f2bbff1e) 以降が必要です。それより前の版は終了コード 2 で終わり、`stderr.log` に `sources` と記録します。変更の前後でどちらもバージョンが 0.1.0.dev0 のため、事前検査では区別できません。

### UVM create/1

正本はテンプレート側の [JSON Schema](https://github.com/kurochan001/kirimasim-uvm-template/blob/main/schemas/create-1.schema.json)、[互換性規則](https://github.com/kurochan001/kirimasim-uvm-template/blob/main/docs/integration/create-json.md)、[呼び出し仕様](https://github.com/kurochan001/kirimasim-uvm-template/blob/main/docs/integration/vscode.md)です。[試験用の固定データ](../test/fixtures/uvm/NOTICE)に取得元のリビジョンを記載しています。拡張機能で計画 ID を計算しません。

専用の `--uvm` 接続では案件識別用の `uvm.open` を提供します。テンプレート指定時には `uvm.prepare`、`uvm.start`、`uvm.status`、`uvm.cancel` も提供します。準備処理では出力先、スキーマ、スクリプトを確認し、テンプレートのコードはまだ実行しません。プレビューと作成には同じ接続の異なる使い切りトークンが必要です。テンプレートを作業ディレクトリにして Python を引数配列で起動し、シェルは使いません。

```text
<python> -E -s -B <template>/scripts/dv.py create --json --name my_dma --output /work/my_dma
```

任意の引数は `--copyright=<1行の文字列>` と `--git-init` です。承認後の2回目だけ `--apply --expect-plan-id <planId>` を追加します。計画が変わったら再確認が必要です。各呼び出しは60秒を上限とし、キャンセルや切断時は SIGTERM を送り、強制停止まで2秒待ちます。標準出力は 1 MiB、標準エラーは 64 KiB を上限に別々に読み、ログには結果と診断のバイト数だけを残します。標準エラーの原文、パス、環境変数、引数は記録しません。

| 検査 | 期待値 |
| --- | --- |
| 形式 | 標準出力には `kirimasim-uvm-template.create/1` の厳密な UTF-8 JSON オブジェクト1件。各警告・エラーにはコードとメッセージが必要。未知の項目は無視し、未知のコードは表示する |
| 成功 | 終了コード 0 で、段階に応じて `preview` または `created`、エラーは空。指定した名前と絶対パス、テンプレート名、40桁または64桁の小文字16進リビジョン、正のファイル数、非負のディレクトリ数、`sha256:` と64桁の小文字16進数を確認する |
| エラー | 先頭のエラーと終了コード 1、2、3 の整合を検査。項目別のエラーをすべて表示し、`TEMPLATE_CHANGED` では計画を破棄。自動再試行しない |
| 作成時 | 案件、テンプレート、計画 ID、件数、3つの資料がプレビューと一致すること。警告の変化は許容。リンクをたどらず通常ファイルを確認し、`project.toml` のスキーマ `kirimasim-uvm-template.project/1`、role が `project`、名前が指定どおりであることを検査する |
| 資料を開くとき | `entryPoints` の `readme`、`specification`、`guide` を案件内の相対パスとして使う。各ワークスペースフォルダーにつき 1 案件のリンクをメモリに保持する。別のウィンドウでの復元用には、最後に作成した 1 案件の資料の相対パスと、ホストと案件の場所から計算したハッシュだけを保存する。表示時とクリック時に所属ルートとパスを確認する。既存案件を開くには識別ファイルだけが必要で、テンプレートは不要 |

## 4. 拡張機能と Python サービスの内部通信案

**IPC-01**　これはこのリポジトリの提案です。既定の読取サービスは `hello` と `results` の各メソッドを提供します。V1 の実行専用接続と V2 のビューアー専用接続は `hello` のほかに、それぞれ `runs` または `viewer` のメソッドだけを提供します。拡張機能はUVM 専用接続を含む各接続に同じ標準入出力のプロトコルを使います。信頼済みのルートごとに必要時にサービスを起動します。標準入出力は UTF-8 の JSON を1行に1件、診断は標準エラーとします。子プロセスの出力を制御用の標準出力に混ぜません。

| メソッド | 意味 |
|---|---|
| `hello` | Python プロセスの起動成功後にだけ送る。起動失敗時は標準入力に書き込まず、拡張機能側で `UNAVAILABLE` を返す。サービスが提供する操作 `capabilities` を返す。その操作だけを有効化。通信版は各メッセージの `v` で示す |
| `results.open` | ルートからの相対パス `path` を受けて形式を検査し、`runId`、種別、件数、警告を返す。関連ファイルの基準が必要なら利用者が確認したルート内の `cwd` を指定 |
| `results.list` | `runId`、対象ビュー、絞り込み、`limit`、任意の `cursor` で参照。次ページがなければ `next=null` |
| `results.detail` | 実行 ID と項目 ID から詳細、出典、証拠の参照を返す。開いた後で入力が変わっていれば、`changed` にそのパスと理由を入れ、証拠は返さない |
| `results.close` | 閲覧用の `runId` と関連するカーソルを解放し、`closed=true` を返す。ジョブ停止と分ける |
| `results.waveform` | 指定した `runId` 内のシミュレーションの `index`、フォーマルの `itemId`、UNR の `itemId` と確認済みの再生の `index`、または試行の `itemId` と[一覧にある波形](#試行のファイル)の `path` から波形を特定。再生では `focus` も返し、サンプル、立ち上がりの `tick` と `time`、その直前の tick（`before`）、信号のパスを含める（[MAP-03](#5-ソース信号時間の対応)）。試行では、最初のエラーの時刻が分かれば `focus` に入れて返す。シミュレーションの基準が不明な場合だけユーザー指定の `cwd` を受け付ける。ルートからの相対パスと、シミュレーション結果、その完了記録、またはフォーマルレポート読込時の SHA-256 を返す。シミュレーション結果に記録されたハッシュなら `recordedBy="simulator"` を付ける。試行と、記録のないシミュレーション結果は null。確認の前後に開いている結果を再検査 |
| `results.check` | `runId` と、ファイル通知に含まれていた `paths` を受け取る。その表示の入力と、`paths` に含まれるログと RTL を、開いた時点で分かっているハッシュと比べる。`results.detail` と同じ `changed` か、ハッシュが分からないパスの一覧 `unchecked` を返す。パスは、この表示で使うファイルを選ぶためだけに使う。それ以外のパスは開かずに `unchecked` で返す |
| `viewer.preview` | ローカルの `path` と設定した Surfer の実行ファイルを確認。ファイルサイズ、両方のパスとハッシュ、1回限りのトークンを返す |
| `viewer.open` | トークンを消費し、両ファイルを再検査して専用の一時コピーを開く。任意の `focus` には `signals` と、10進文字列または null の `tick` を指定する。`tick` があれば `signals` は空でもよい。起動と WCP 通信の成否は別々に返す。`focus` を指定した場合は、`focused`、`linked` と、ID が得られなかった信号の一覧 `missing` も返す。時間内に応答がなければ `timedOut=true` を加える |
| `viewer.status` · `viewer.focus` | この接続で開いたウィンドウだけが対象。`viewer.status` は引数を取らず `linked` を返す。`viewer.focus` は `signals` と `tick` を受け取り、上の `focus` と同じ項目を返す。連携していなければ何も送らず `linked=false` を返す |
| `spice.preview` | ルートからの相対パス `path` でネットリストを受け取る。`executable`、`executableSha256`、一度だけ使える `token` を返す。何も起動しない |
| `spice.inspect` ・ `spice.read` | `spice.inspect` は `token` と任意の `text` を受け取り、実行ファイルを照合し直して、`kirimaspice inspect` を1回実行する。[検査した回路](#spice-のネットリスト)の最初のブロックを返す。`spice.read` は `token` と `offset` を受け取り、続きのブロックを返す |
| `waves.open` ・ `waves.plot` | `--waves` で起動した接続だけにある。`waves.open` は相対パス `paths` を1〜100個受け、`files` と SHA-256、点数・信号数・横軸の付いた `plots`、`notes` を返す。`waves.plot` は `plot` の番号と任意の `offset` を受け、最大 2,000 個の信号の名前と、横軸の範囲を返す。保存済みファイルは最初の走査で 128 KiB ごとの SHA-256 を記録し、再読する範囲の各ブロックを照合する。不一致なら `STALE_REFERENCE` を返す。実行中の追記は `waves.grow` に従う |
| `waves.read` ・ `waves.at` | `waves.read` は、1つの `signal`、値の `part`、範囲 `begin`〜`end`、列の数 `columns`、`log` を受ける。すべての点か、点が多ければ[列ごとに4つの値](#spice-のネットリスト)を返す。`waves.at` は最大64個の `signals` と位置 `x` を受け、いちばん近い計算点の値を返す |
| `waves.point` | `plot`、点の番号 `index`、最大 2,000 個の名前 `names`（大文字と小文字は区別しない）を受ける。横軸の値 `x`、見つかった名前の質問の中での番号 `found`、その値 `values` を返す。複素数は1つにつき2個の倍精度。バイナリのファイルでは、この点だけを読む |
| `waves.grow` | 実行が書き終えた `plot` と `points` を受ける。先に、パス1つと、同じ形の `growing` を付けて `waves.open` を呼ぶ。新しいか、長くなった `plots` を返す |
| `runs.preview` | `kind` と任意の `timeoutSeconds` が共通。`inspect` と `simulation` は `top` と順序付きの `sources`、シミュレーションでは任意の `instrument` を受ける。`instrument=true` では `waveFormat`（既定の `vcd` または `fst`）か、波形なしの `extendedCoverage=true`（`--code-coverage=line,branch,expression,fsm`）を使う。`extendedCoverage=true` に `toggleCoverage=true` を添えると、`line,branch,toggle,expression,fsm` になる。`waveDigest=true` は波形の後に [`--wave-digest=sha256`](#波形のハッシュ) を加える。`extendedCoverage`、`toggleCoverage`、`waveDigest` はシミュレーション限定。再表示時も引数の順序まで照合。`formal` は `top`、1件の `sources`、`depth`、`backend` を受ける。`antecedents=true` は4つの引数の後に `--antecedents` を加える。`backend=native` 限定。`scan` は共通項目に加えてルート相対の `plan` だけを受ける。`rerun` は、ワークスペースフォルダーからの相対ディレクトリ `regression` と `root`、テスト名 `test`、表示中の `resultsSha256` を受ける。`regression` は、ルート相対の `plan` と、任意でディレクトリ `root`、一覧 `tests` と `tags`、フラグ `waveRerun`・`coverage`・`randomSeeds` を受ける。`uvmRegression` は、`tags` とフラグ `waveRerun`・`evidence`・`formal` だけを受け、すべて任意。`spice` はルート相対の `netlist` と、任意の `set` と `probe` を受ける（[SPICE-05](#spice-のネットリスト)）。実行ファイル、引数、作業ディレクトリ、ハッシュ、出力先を返す。ファイル作成もツール起動もしない |
| `runs.start` | 直近のプレビューの `runId` を受ける。`spice` では任意で `paused`、サービスが `spice.retryStep/1` を示した場合は `retryStep` も受ける。設定と入力・実行ファイルのハッシュを再検査し、新規ディレクトリを確保してワーカーを1つ起動 |
| `runs.status` ・ `runs.cancel` | その接続の `runId` だけを受け、現在の状態を返す。停止の重複に副作用はない。PID は受け付けない |
| `runs.control` | [制御可能な SPICE の実行](#spice-のネットリスト)で `runId`、`method`、`params` を受ける。`run`（`until` は任意）、`step`（`count` は任意）、`pause`、`pace`（`rate` の値か `null`）、`set`（`settings` と `elements`）を使える。未収束で停止中は `set` に `failureId` と `settings` を渡し、続いて `retry` に `failureId` だけを渡す。現在の状態を返す |
| `runs.settings` | その接続の `runId` と、任意で `elements` を受ける。いま変えられる[設定](#spice-のネットリスト)と、その素子の値を返す |

実行用の接続（`--runner=<絶対パス>`、PATH 検索は `--runner=`）ごとに起動できる実行は最大1件です。過去の結果を引数として使うコマンドはありません。プレビューごとに128ビットのランダムな ID を割り当て、前のプレビューは無効にします。拡張機能はホストとプレビューを表示し、利用者の確認後に `runs.start` を送ります。実行中は250ミリ秒間隔で状態を問い合わせます。kirimaspice が進み具合を報告している間は、100ミリ秒間隔です。

実行中に停止要求を受けるか `timeoutSeconds` に達すると、実行サービスは TERM を送る前に `seq` を進めて `stopping` を通知します。停止要求が先なら `stopReason` は `requested`、時間切れが先なら `timeout` です。停止を再度求めたり接続が切れたりしても理由と連番は変わりません。信号を送る前に自然終了を確認できた場合は、`finished` で終了コードを保ち、暫定の停止理由を消します。

手動で停止すると250ミリ秒の待機を打ち切ります。クライアントが送る `runs.cancel` は最大1回です。時間切れの場合も含め、`stopping` を受け取った後は `runs.status` だけを繰り返します。同じ `seq` で状態や停止理由が変わった応答は受け付けません。`running` から `waiting`、`stopping` から `waiting` や `running` には戻れません。最初の停止理由を別の理由に変更することもできません。`runs.start` を送らずにプレビューを取り消した場合、起動前の取消だけを確定できます。

`finished` と起動後の取消には符号付き32ビット整数の終了コードが必要です。実行中の応答には終了コードを含められません。`endUnconfirmed` にはグループリーダーの終了コードが入る場合があります。結果を返せるのは、`finished`（3種類の回帰テストと、`control` のある kirimaspice の実行では `cancelled` も可）で入力の不一致がなく、プレビューしたパスと SHA-256（小文字16進数64桁）がそろっている場合だけです。未知の状態や矛盾した応答を受け取ると、クライアントは状態の問い合わせを終え、`endUnconfirmed` として未確認の結果と終了コードを破棄します。自然終了が確認できた場合は引き続き停止要求よりも優先します。

`runs.start` の前にプレビューを取り消すと、その ID で起動できなくなり、ディレクトリは作りません。新しいプレビューは取得できます。すでに出力先を確保した場合、実行サービスは要求を保存し、起動前に停止要求や切断の有無を確認します。起動前の取消では `state=cancelled`、`cancelledBeforeLaunch=true`、`stopReason=requested`、`exitCode=null` を返します。保存した記録の `started` は要求の時刻です。読取サービスはこの記録にログや結果へのリンクを表示しません。起動後に停止が確定した場合はプロセスの終了コードが必要です。

実行サービスは `runs.start` で改めて求めた SHA-256 をプレビューと照合します。`request.json` を保存した後、照合に使ったファイルの識別情報、サイズ、時刻を再確認します。選択した各ソース、該当する場合は U0 の計画・結果・カバレッジ、解決済みの実行ファイルと InFormal の補助実行ファイルが対象です。再確認に失敗すると `state=failedToStart`、`inputsChanged=true` となります。終了コードやツールの出力はなく、自動再試行もしません。`outputConflict=true` との併記は認めません。再確認中に受理した停止要求を優先し、その場合は `cancelledBeforeLaunch=true` とします。ファイルのロックや、指定されていない依存ファイルの確認は行いません。

実行サービスは起動直前に、ワークスペース内のパスが確保したディレクトリと元の `request.json` を指すことを確認します。ログ、`completion.json`、ツール自身が作る子ディレクトリを含め、予定した出力名が空いていることも確認します。リンク先のないシンボリックリンクを含めて同名の項目がある場合や、ディレクトリや要求の変更を検出した場合は `state=failedToStart`、`outputConflict=true` とし、ツールを起動しません。保存した競合記録には終了コード、停止理由、版、ログのハッシュ、打ち切った出力、結果はありません。読取サービスはログを読みません。

結果の読込前と完了記録の保存前にもディレクトリと要求を照合します。起動後に変更を検出した場合は、実測したプロセスの状態と終了コードを保ち、結果ファイルから得た情報を破棄し、完了記録を書き込みません。CLI の実行中にワークスペースをロックする仕組みはありません。完了記録を保存できない場合、実行サービスの状態応答は `recordError=true` となります。拡張機能は結果を自動で開かず、通知から実行記録を開く操作も表示しません。

設計解析では、要求したトップと `path` と `definition` の両方が一致するインスタンスが1件だけあることを実行サービスが確認します。ほかのパスはすべてトップ名とドットで始まる必要があります。ファイル内で子孫が親より先に出てきても構いません。不一致の場合は `inputMismatch=true` とし、結果の参照を省きます。

保存した設計解析の結果へのリンクを提示する前に、読取サービスは記録されたソース順で `inspect --top=<top> ./<source> … --depth=all --format=json` を再構成します。設計解析とシミュレーションのソースは、大文字と小文字を区別せず `.sv` または `.v` に限ります。`*` や `?` を含むパスと、`...` で始まる名前を含むパスは、kirimasim がパターンとして扱い、書き方では防げません。`runs.preview` はそのようなソースを `REFUSED` で断り、`pattern` にそのパスを入れます。古い版の拡張機能がそのようなソースで実行した記録には、照合済みの入力がないものとして扱います。コマンドが違う場合は `artifact` を省き、ログは引き続き閲覧できます。`fromExecution` で階層が一致しない場合は、`inputs` に対して `STALE_REFERENCE` を返します。ルートの照合に RTL は読みません。直接開くファイルは、複数のルートを含むものや階層の一部だけを出力したものでも構いません。

シミュレーション結果の `args` は、計測オプション、相対パス、ソースの順序を含めて確認した引数と完全に一致する必要があります。一致しなければ実行サービスは `inputMismatch=true` とし、結果の参照を省きます。実行記録を開き直すときは、読取サービスがトップ、ディレクトリ、選択したソース、計測設定から引数列を再構成します。結果へのリンクを提示する前に要求の引数を照合し、カバレッジを読む前に結果の引数も照合します。照合に失敗した場合も保存済みのログは閲覧できます。

フォーマル検証のプレビューでは `backend=native` または `backend=informal` を選びます。引数は単純識別子のトップ、10進の深さ（2〜256）、`./` を付けた単一の DUT パス、`runs/<id>/<backend>` です。最後のディレクトリは検証器が作成します。InFormal の場合は同階層の `informal` のパスとハッシュも `companion` と `companionSha256` に記録します。レポートの方式・トップ・深さに相違があれば `inputMismatch=true` として自動では開きません。終了コードと全体判定が矛盾するときは `exitMismatch=true` とし、レポートは閲覧できます。`results.open` のフォーマル応答の `result` はレポートのパスと SHA-256 を含みます。このハッシュが識別するのはレポートだけです。以下の V0 の例では同梱レポートのハッシュを使っています。

レポートを伴うフォーマル実行の記録では、読取サービスが記録されたトップ、深さ、単一の DUT、選択した方式の出力ディレクトリから4引数を復元します。この処理で DUT や実行ファイルを開くことはありません。引数に相違があれば `results.open` は実行記録に `inputMismatch=true` を付け、`artifact` を省きます。`fromExecution` でリンクをたどると、VCD を読む前にレポートの検証方式、トップ、整数の深さを照合します。相違があれば `inputs` に対する `STALE_REFERENCE` を返します。ビューではリンクを外し、ログは引き続き読めるようにします。

スキャンのプレビューには、ルート相対パスと SHA-256 を持つ `inputs.plan`、`inputs.result`、`inputs.coverage`、順序付きの `sources` のハッシュ、`dut` のパスが入ります。固定の引数列は `scan ./<plan> --out runs/<id>/scan` です。拡張機能が作るのは実行の親ディレクトリまでです。スキャナーが子ディレクトリを作り、最後に manifest を書きます。manifest の引数、計画、順序付きの入力の識別情報に相違があれば、応答に `inputMismatch=true` を付け、自動で開く結果の参照を省きます。保存済みの scan では `results.open` が manifest のパスと SHA-256 を `result` として返します。

スキャンの実行記録では、`scanInputs` の `plan`、`result`、`coverage`、`dut` に記録されたワークスペース相対パスを返します。読取サービスは固定の引数列、入力パスの重複の有無、ハッシュの形式、DUT が `sources` に含まれることを確認します。実行記録は読めてもスキャンの要求に不備があれば、`inputMismatch=true` とし、`artifact` と `scanInputs` を省きます。

`fromExecution` を指定すると、manifest の `argv`、計画のパスとハッシュ、入力パスの基準、順序を含む各入力の役割、パス、SHA-256 をその要求と照合します。入力名は計画のディレクトリを基準に文字列だけで解決し、元の入力ファイルにはアクセスしません。相違があればスキャンの出力3ファイルを読む前に、`inputs` に対する `STALE_REFERENCE` を返します。実行記録とログは引き続き読めます。

回帰テストの引数は、`run ./<plan> --root ./<root>` の後に、選んだテストごとの `--test`、タグごとの `--tag`、選んだ場合の `--random-seeds`、`--coverage`、`--wave-rerun`、最後に `--out runs/<id>/regression` です。計画の拡張子は `.toml`、`.json`、`.xlsx`、`.csv` のいずれかです。プレビューのためには何も起動しません。

| プレビューのキー | 内容 |
|---|---|
| `sources` | 計画とその SHA-256。CSV の計画では、kirimasim-regress が一緒に読む隣の `builds.csv`、`defaults.csv`、`about.csv`、`coverage.csv`、`exclusions.csv` も含む。結果の `plan.sha256` は、計画のファイルだけのもの。起動の前にすべてのハッシュをもう一度計算するので、後から増えたファイルにも気付く |
| `planTests` | TOML と JSON で、2,000 件か 512 KiB までの項目。`name`、`script` と `interpreter`（または `build` と `simulator`）、`runs`、`tags`、`skipped` を持つ。seed が個数でも一覧でもなければ、`runs` は `null`。実行記録には残さない |
| `testCount`、`selectedCount`、`runs` | 計画のテストの数、選択したテストの数、波形付きの再実行を除く実行回数。Excel や CSV のように分からなければ省く。その場合、`tests` と `tags` は受け付けない |
| `starts`、`startCount` | 選択したテストが起動するスクリプト（`interpreter` があればその後に置く）とシミュレーターの、最初の 20 件と全体の数。テストの一覧が長すぎる場合にも返す。実行記録には残さない |
| `root` | 要求されたディレクトリ。要求がなければ、計画のある場所からワークスペースフォルダーまで上へたどり、計画のスクリプトがすべてそろう最も近い場所。なければ計画のある場所。波括弧の名前を含むものは、あるとみなす |
| `missingScripts` | 選択したテストのスクリプトのうち、`root` の下にないもの。5 件まで |

8 MiB を超える計画、テストのない計画、名前がない・重複する・形式が違うテストを含む計画は拒否します。そのほかの検査は kirimasim-regress が行います。新しい `regression.json` は、`replay` がなく、`plan.sha256` が確認したファイルのもので、選択が要求したテスト、タグ、`random_seeds` とちょうど一致し、項目と優先度の指定がないときに受け付けます。一致しなければ `inputMismatch=true` とします。保存した記録を開くと、`plan`、`planRoot`、`tests`、`tags`、選んだフラグを返します。

**UVM プロジェクトの回帰テスト。** `uvmRegression` では、ワークスペースフォルダーそのものがプロジェクトでなければなりません。`scripts/dv.py` と、ちょうど1つの `vplan/*_items.xlsx` があり、その隣に TOML の写しがあるフォルダーです。起動するのは、実行サービスに指定された Python です。仮想環境がそのまま使えるように、渡されたパスで起動します。引数は端末と同じで、`scripts/dv.py regress --tag <タグ>…` の後に、選んだ場合の `--wave-rerun`、`--evidence`、`--formal`、最後に `--out runs/<id>/regression` です。プレビューのために[リーダー](../service/kirimasim_reader/uvm_run.py)が起動するものはありません。

| プレビューのキー | 内容 |
|---|---|
| `table`、`sources` | 検証項目表の TOML の写し。そのハッシュを、Excel のファイルと `scripts/dv.py` のハッシュとともに、起動の前にもう一度計算する |
| `knownTags` | 検証項目表のタグ。独立した部分の名前である `evidence` と `formal` は除く。タグ `functional`、`evidence`、`formal` がすべてあれば `nightly` を加える。`evidence=true` と `formal=true` にも、それぞれのタグが必要。テストのない部分は失敗し、まとめにも現れないため。受け付けるのはこの一覧にあるものだけで、`nightly` は単独に限る。実行記録には残さない |
| `tags` | 要求されたタグ。要求がなければ `smoke`、それもなければ表の最初のタグ |
| `waveforms` | 検証項目表に `wave_arg` があるか。なければ、`dv.py` と同じく `waveRerun=true` を拒否する |
| `planTests`、`starts`、`startCount`、`testCount`、`selectedCount`、`runs` | `regression` と同じ。`planTests` と `testCount` のほかは、実行するすべての部分を合わせたもの |

新しい `summary.json` は、実行名が `regression` で、`parts` が確認した部分とちょうど一致し、それぞれのタグも一致し、各部分の `regression.json` の `plan.sha256` が、確認した TOML の写しのものであるときに受け付けます。一致しなければ `inputMismatch=true` とします。まとめには、部分のハッシュがありません。そこで、完了記録の `attemptsSha256` は、すべての部分の `regression.json` と `results.jsonl` を対象にします。値は、`<SHA-256>  <部分>/<ファイル>` の行をその名前の順に並べ、各行を改行で終えたものの SHA-256 です。`results.open` は、テンプレートの回帰テストすべてについて、同じ値を `partsSha256` に、`summary.json` のパスと SHA-256 を `result` に返します。保存した記録を開くと、`table`、`tags`、選んだフラグを返します。

回帰テストと再実行の実行中は、`runs.status` に `progress` が付くことがあります。`ended` は `results.jsonl` に行がある1回目の試行の数、`failed` はそのうち合格しなかった数です。UVM プロジェクトでは、すべての部分を合わせて数えます。表示だけに使い、保存しません。

再実行の引数は `run --rerun ./<regression> --root ./<root> --test <test> --wave-rerun --out runs/<id>/regression` です。ワークスペースフォルダー自体は `.` で表します。試行に記録されたコマンドは使いません。プレビューには、`test`、失敗した `seeds`、`stopSeconds`、ハッシュ付きの `inputs.regression`・`inputs.results`・`inputs.plan` が入ります。`runner` は、このテストについて計画が指す `script`、または `build` と `simulator` です。`results.jsonl` のハッシュが要求と異なる場合や除外された行がある場合、`plan.json` がないか SHA-256 が `plan.digest` と異なる場合、そのテストに失敗した試行がない場合、ワークスペースフォルダーが回帰テストそのもので `runs/` がその中にできてしまう場合は拒否します。実行サービスは `kirimasim-regress` を1回起動します。ジョブを起動するのはこのツールで、それぞれ別のセッションで動きます。

kirimasim-uvm-template の `dv.py regress` は、`--uvm` と `--sync-random` を環境変数だけでジョブに渡します。計画にも `regression.json` にも残りません。そこでプレビューは、試行の `out/` か `out/<test>/` にある `run.json`（`kirimasim-uvm-template.run/1`）を、そのテストの試行から順に、最大 100 件の試行で探します。`uvm` を持つ最初のものから、`environment` に `DV_UVM`、`DV_SYNC_RANDOM`（`0` か `1`）を入れます。`1` で、マスターシードの記録もあれば、`DV_SYNC_MASTER_SEED` も入れます。実行サービスは、これらを自分の環境変数に加えて起動し、`request.json` に残します。記録を開き直すときは、この3つの名前と想定した形式の値だけを認めます。該当するファイルがなければ、`environment` はありません。

停止すると、`kirimasim-regress` はジョブを1つずつ終わらせてから 130 で終了します。そのため実行サービスは、このプロセスだけに TERM を1回送ります。同じプロセスグループには、ツールがジョブの残りを探すための `ps` もいるためです。`dv.py` のように、ツールを起動したスクリプトがシグナルを伝えずに終わったときは、グループに1回送ります。そうしたスクリプトが自ら異常終了し、ツールだけが動いているときも、3 秒後に同じように送ります。この場合、実行の終了コードはスクリプトのもので、`stopReason` はありません。その後、最長 `stopSeconds` まで待ちます。長さは 10 秒に、同時に動くジョブ1つにつき、猶予と 6 秒を加えたものです。回帰テストでは、同時に動く数をはじめはホストの CPU の数とし、停止するときに `regression.json` の `jobs` から読みます。プレビューでは、猶予と同時に動く数を保存した回帰テストから読みます。停止するときは、ツールが最初のジョブより前に書く新しい `regression.json` からも読み、長いほうを使います。ツールを強制終了した場合はジョブが残っている可能性があるため、状態を `endUnconfirmed` とします。新しい `regression.json` が `cleanup_error=true` の場合や、ツール自体の失敗で終了も中断もしていない場合は、`jobsMayRemain=true` とします。UVM プロジェクトではすべての部分を調べます。`dv.py` が最後に書く `summary.json` は必要ありません。新しい `regression.json` は、`replay.results_sha256`、計画のダイジェスト、再実行したテストと seed の集合が要求と一致するときに受け付けます。一致しなければ `inputMismatch=true` とします。`regression.json` には新しい `results.jsonl` のハッシュがないため、完了記録の `attemptsSha256` に残します。保存した記録を開くと、`test`、`seeds`、`rerunOf`、`rerunRoot` を返します。

状態の応答には `runId`、`seq`、`state` が入ります。`seq` は0から始まり、更新ごとに増えます。状態は `waiting`、`running`、`stopping`、`finished`、`cancelled`、`failedToStart`、`endUnconfirmed` です。実行サービスは `request.json` と、書き込める場合は `completion.json` を保存します。時刻、終了情報、打ち切ったログ名、取得できた結果のパス、ハッシュ、ツールの版を記録します。シミュレーションと scan の整数の `exit_code`、またはフォーマル判定から期待される値がプロセスの終了コードと異なる場合、実行サービスは `exitMismatch=true` とします。この不一致だけなら結果は閲覧できます。

自動表示では、拡張機能が `results.open` に固定の出力パスを渡し、`expectedSha256` に完了時の `resultSha256`（小文字の16進数64桁）を設定します。`expectedSha256` と `fromExecution` は併用できません。読取サービスは `runs/<id>/` の下でリンクを経由しない通常ファイルだけを受け付け、JSON の解析前にハッシュを照合し、出力パスに対応するスキーマを検査します。U0 の manifest の解析には照合したバイト列をそのまま使います。拡張機能は返されたパスとハッシュを再確認してから、実測した終了コードとともに結果を登録します。

実行直後は、実行サービスと同じワークスペースフォルダーの読取サービスに結果を渡します。そのフォルダー内の相対パスから組み立てた URI と、スキームと authority を含む結果の URI 全体を照合します。保存した実行ディレクトリまたはその記録の一方を開くとき、次の形式に一致し、`runs/` の直上がワークスペースフォルダーであれば、そのフォルダーを使います。`runs/` 自体もワークスペースフォルダーの場合に `runs/<id>/` の接頭辞を維持できます。レポートを直接選択した場合は引き続き最も近いワークスペースフォルダーで読みます。未保存の編集は、そのファイルを含む各フォルダーの実行の入力と照合します。

`results.open` は閲覧 ID を発行する前に、リンク先とビューに使った入力ファイルの識別情報、サイズ、時刻を再確認します。実行記録から開いた結果では、ソースへの移動のために記録を読み直しても、この要求で各記録を最初に確認したときの情報を使います。最終確認で変更を検出すると、読取サービスは相対パス `path` を伴う再試行可能な `STALE_REFERENCE` を返し、実行を登録しません。確認にはファイルのメタデータを使い、ロックは取りません。開いた後もファイル変更通知とプレビューごとの確認を使います。

保存した実行記録を開くには、`results.open` に `runs/<id>`（小文字の16進数32桁）またはその中のどちらかの記録を指定します。`request.json` は必須です。読取サービスはディレクトリと実行 ID を確認し、`completion.json` があれば開始時刻と、記録されている場合は `requestSha256` を照合します。完了記録がないときは `state=endUnconfirmed` と `completionMissing=true` を返します。矛盾する記録は開きません。応答には `kind=execution`、閲覧用の新しい `runId`、元の `executionId`、記録があれば `recordedExitCode`、常に `observedExitCode=null` が入ります。読取サービスが PID や保存済みのコマンドでプロセスを操作することはありません。

任意の `artifact` には結果のパスと SHA-256 が入ります。このパスと、現在の閲覧 ID を設定した `fromExecution` を `results.open` に渡します。読取サービスは記録を再確認し、操作ごとに決まったリンクを含まないパス、ハッシュ、結果の種別を照合します。フォーマルでは方式、トップ、深さの一致も必要です。新しい閲覧 ID の応答には完了記録の `recordedExitCode` が入り、`observedExitCode=null` のままです。両方の実行記録を監視します。どちらのオプションも指定せずにファイルを直接開いたときは、実測値も完了記録の終了コードも付きません。結果や判定と食い違いがあれば、元の内容を維持して Runs に警告を表示します。

`fromExecution` で開いた結果には、ファイル名 `request.json` と `completion.json` をキーに各 SHA-256 を格納した `recordHashes` が付きます。その結果を開き直すときは、元の出力の `expectedSha256` と、この組を指定した `expectedRecordHashes` を渡します。両記録のハッシュは小文字の16進数64桁です。読取サービスは固定の出力パスから実行ディレクトリを特定し、ログを読まずに両記録を照合します。関連ファイルを読む前に操作別の検査も繰り返します。記録や出力に変更があると関連付けは無効になります。元の実行記録のビューは閉じていても構いません。

同じ入力の再読込でリーダーがファイルを拒否すると、直接開いた実行記録もファイル通知を待たずに `open` から `changed` に移ります。拡張機能は以前の閲覧 ID と概要を残し、該当する比較と診断を消去して出力操作を無効にします。タイムアウトやファイルパスを伴わない通信フレームの上限超過では、現在の状態を維持します。

実行直後に自動で開いた結果を開き直すときは、`expectedSha256` だけで出力の同一性を照合し、拡張機能が実測した終了コードを保持します。初回の読取で隔離された出力も同様です。どちらの再読込でも前の接続の閲覧 ID は再利用しません。ファイルを直接開く場合の動作は変わりません。

`requestSha256` 付きの `failedToStart`、起動前の入力変更、出力先の競合、起動前の取消では、読取サービスは両方のログを読みません。ツールの版、結果、ソースの照合結果、不一致を表すフィールドは記録できません。出力のハッシュや打ち切りの記録も認めません。クライアントは `running` の後の起動失敗や、起動前の状態でツールの出力を伴う応答を拒否します。要求のハッシュも競合フラグもない旧形式の `failedToStart` では、未照合の診断ログを引き続き開けます。

`endUnconfirmed` に `logSha256` がある場合、読取サービスはそこに列挙されたログだけを読みます。実行サービスが出力先の両方を排他的に作成できなかった場合は空のオブジェクトを記録し、読取サービスが `LOG_CAPTURE_FAILED` を返します。入出力エラーで保存が中断した場合は、最後の書き込みで一部だけ保存できた分も含めてハッシュを計算します。旧形式や完了記録がない場合の互換性のため、`logSha256` 自体がない場合は従来どおり処理します。

`streams` の各要素は `itemId`、名前、バイト数、SHA-256 で保存したログを識別します。実行サービスは保存したバイト列の `logSha256` を記録します。プロセスグループの終了や出力ストリームの閉鎖を待つ期限に達した場合もハッシュを残し、`state=endUnconfirmed` として `ended` に最終確認時刻を記録します。グループリーダーの終了コードがあっても、結果へのリンクは表示しません。ログのプレビューには、以後の出力が保存されていない可能性を表示します。ハッシュが一致しないログだけを非表示にします。ハッシュを持たない旧記録も開けます。ハッシュの記録がないログは `verified=false` です。`truncated` は保存時の打ち切りを示します。記録は各2 MiB、ログは各8 MiB が上限で、設定したファイルサイズ上限も適用します。

読取サービスは記録を開くときと各ブロックの要求時に、ログの読取前後でハードリンクを検査します。同じ実行の `request.json`、`completion.json`、要求にある結果とファイルの識別情報を照合します。シミュレーションでは `coverage.json`、`waves.vcd`、`waves.fst`、U0 では `scan/manifest.json` と同じディレクトリの所定の出力3ファイルも対象です。標準出力と標準エラーが同じファイルを指す場合は、それぞれの `logSha256` との一致が必要です。記録を開く際、所定のファイルと競合したログや、他方と共有していてハッシュの記録がないログを `streams` から除き、`LOG_SHARED` を追加します。`message` はログ名、`sharedWith` は相手のファイル名です。`results.detail` で競合を検出した場合は `path` と `sharedWith` を添えて `REFUSED` を返し、ログの内容を返しません。

`results.detail` に閲覧 ID、項目 ID、`log=true`、0から始まるバイト位置 `offset` を渡します。応答の `log` は最大512 KiB のデータを `base64` で返します。`offset`、全体の `size`、ファイルの `sha256`、次の位置 `next`（末尾は null）が付きます。読取サービスは各ブロックを実行記録を開いた時点の内容と照合します。ログが複数のブロックに分かれる場合は最後のブロックを返す前にファイル全体を再照合します。すでに返した部分が変わっていれば、完了記録にハッシュのない旧形式でも `STALE_REFERENCE` を返します。拡張機能は結合したバイト列を検査してから UTF-8 として復号し、よく使われる形式の認証情報を伏せて表示します。

ログ、定義元、最初のエラー、カバレッジのソースのプレビューでは、`results.detail` が各ブロックの読取前に実行の入力を照合します。バイト列を返す前に、同じファイルの識別情報・サイズ・タイムスタンプを再確認します。完了記録がなかった場合は `completion.json` が引き続き存在しないことを確認します。変更があれば `changed.path` と `changed.reason` を返し、本文を返しません。1 ブロックで収まる場合も対象です。この検査はファイル変更通知を必要とせず、ファイルをロックしません。

EOF は停止要求です。ワーカーは新規の POSIX プロセスグループを管理し、TERM を送り、0.5秒待って必要ならリーダーを回収する前に KILL を送ります。グループの消滅とストリームの終了を確かめます。リーダーの回収後にそのグループに停止信号は送りません。グループから離脱したプロセスは対象外です。

UI-09 の比較には、`results.detail` が返す出典を使います。シミュレーション側は読取時に計算した結果・計測値の SHA-256、UNR 側は `manifest.inputs` の `role=result` と `role=coverage` の SHA-256 を区別します。測定点とフォーマルの各欄は IO-03〜05 に従います。不足した来歴をラベルやファイル名から補いません。比較によって新しい検証結果は作りません。V0 は各組を次のように判断します。

| 組 | 同じ行に並べる条件 | 不一致とする条件 | それ以外 |
|---|---|---|---|
| シミュレーションと UNR | 測定点の種類、完全名、位置が同じで、結果とカバレッジのファイルの SHA-256 が UNR の manifest の `role=result` と `role=coverage` に一致する | 種類、名前、位置、ハッシュのどれかが違う。同じカバレッジファイルでカウンターが違う。UNR が `MAPPING_ERROR` を報告した | 来歴未確認とし、足りないものを示す |
| シミュレーション同士、UNR 同士 | 種類、完全名、位置が同じで、両方が同じ設計の指紋を持つ | 種類、名前、位置、指紋のどれかが違う | 来歴未確認 |
| フォーマルと任意の実行 | V0 のレポート形式には DUT のハッシュがないため、並べない | ラベル、種類、トップのどれかが違う。assert と cover を組にした。完全名の末尾がラベルと一致しない。generate ブロックやインスタンスの中のプロパティでは、ラベルは `slot[0].cp` のようなパスになる | 来歴未確認。DUT のハッシュ、トップのインスタンス、初期値と仮定、サンプルと時刻の対応が足りない |

- 行、分岐、トグルには固有の名前がありません。完全名の代わりにインスタンス、`ordinal`、`arm` を照合し、カウンターには `count` を使います。UNR の結果にある立ち上がりと立ち下がりは、シミュレーションの信号のそのビットと比べます。選択画面に出すシミュレーションの測定点と信号は、開いている UNR の結果にある種類とインスタンスのものだけです。
- 3件以上を同じ行にまとめるには、すべての組で直接の対応を確認します。根拠がそろわないときは、対応を確認できた組ごとに表示し、不一致や来歴未確認の組も残します。同じカバレッジファイルなら、ファイル番号と記録されたカウンターも照合します。異なるソース表でファイル番号が違う場合は対応表が必要です。
- `results.open` が必要に応じて返す `watchedPaths` は、VCD やリンクを含む監視対象のルート相対パスです。`results.detail` はハッシュを照合し、証拠を返す前にファイルの識別情報や更新時刻、リンク先を再確認します。照合中に差し替えを検出すると `changed` を返します。以前の判定は表示したまま、拡張機能が該当する比較を解除し、トレース、VCD 参照、試行の出力先を非表示にします。入力に未保存の編集がある場合も、取り消すまで同様に扱います。
- ファイル通知を受け取るか、ハードリンク経由で保存すると、`results.check` を送ります。応答に `changed` がなく `unchecked` が空の場合だけ、結果を `open` のままにします。エラー、時間切れ、それ以外の応答では変更ありにします。照合は結果ごとに1つずつ行い、その間に届いた通知は次の照合にまとめます。照合中に結果が開き直された場合は、新しい `runId` でもう一度照合します。
- ソース座標の各値は、精度を保つため $2^{53}$ 以上なら10進文字列、それより小さければ JSON の整数で送ります。
- 期限切れの `results.open` が遅れて成功した場合、同じ接続で `results.close` を1回送ります。遅れた応答でビューに実行を追加しません。

`id` は要求ごとに一意の文字列です。応答は同じ `id` と `result` または `error` の一方を持ちます。例は初回の機能交渉です。

```json
{"v":1,"id":"q1","method":"hello","params":{}}
```

```json
{"v":1,"id":"q1","result":{"capabilities":["results.open","results.list","results.detail","results.close","results.waveform","results.check"]}}
```

応答の例です。エラー時には再試行の可否と理由を含めます。

```json
{"v":1,"id":"q2","error":{"code":"INCOMPLETE","message":"manifest.json is missing","retryable":true}}
```

### V0 の通信例

リポジトリをルートにして [report.json](example/report.json) を開きます。奇数行が拡張機能の要求、偶数行がサービスの応答です。`r1`、`p1`、`c1` はこの接続内の例です。

```jsonl
{"v":1,"id":"q3","method":"results.open","params":{"path":"docs/example/report.json"}}
{"v":1,"id":"q3","result":{"runId":"r1","kind":"formal","total":2,"warnings":[],"backend":"native","top":"fsm","depth":3,"result":{"path":"docs/example/report.json","sha256":"765db751a11a225473d4b6dbc4911e1c4c354d6f858153581a21205e314f51ec"},"status":"INCONCLUSIVE","assumptions":[],"observedExitCode":null}}
{"v":1,"id":"q4","method":"results.list","params":{"runId":"r1","view":"formal","filter":{},"limit":1}}
{"v":1,"id":"q4","result":{"runId":"r1","total":2,"matched":2,"items":[{"itemId":"p1","id":"cp_10","kind":"cover","status":"COVERED","sample":2}],"next":"c1"}}
{"v":1,"id":"q5","method":"results.detail","params":{"runId":"r1","itemId":"p1"}}
{"v":1,"id":"q5","result":{"runId":"r1","itemId":"p1","origin":"properties[0]","id":"cp_10","kind":"cover","status":"COVERED","sample":2,"trace":[{"en":1,"hi":0,"lo":0},{"en":1,"hi":0,"lo":1},{"en":0,"hi":1,"lo":0}]}}
{"v":1,"id":"q6","method":"results.list","params":{"runId":"r1","view":"formal","filter":{},"limit":1,"cursor":"c1"}}
{"v":1,"id":"q6","result":{"runId":"r1","total":2,"matched":2,"items":[{"itemId":"p2","id":"cp_11","kind":"cover","status":"NOT_REACHED"}],"next":null}}
{"v":1,"id":"q7","method":"results.close","params":{"runId":"r1"}}
{"v":1,"id":"q7","result":{"closed":true}}
```

![拡張機能の要求と読取サービスの応答の順序。hello は results.open、results.list、results.detail、results.close、results.waveform、results.check の機能を返す。results.open に docs/example/report.json を渡すと、サービスはファイルを読んで schema を検査し、runId r1、種類 formal、総数2、状態 INCONCLUSIVE、observedExitCode null を返す。limit 1 の results.list は p1（cp_10、サンプル2で COVERED）とカーソル c1 を返す。p1 の results.detail は出典 properties\[0\] と3行の trace を返す。カーソル c1 の results.list は p2（cp_11、NOT_REACHED）と next null を返す。r1 の results.close は closed true を返す。解放や再接続の後の c1 は STALE_REFERENCE になり、古い選択の世代への応答は破棄する。](diagrams/ipc-sequence.ja.svg)

- `total` は対象ビューの総数、`matched` は絞り込み後の件数、`items` は今回のページです。既定は元ファイルの順、`limit` は1〜500、既定100です。`filter={}` は全件、`kind`、`status`、`instance`、`part`、`item`、`test`、`seed`、`attempt`、`group`、`change` の指定は完全一致の AND 条件です。`itemId` は実行内で一意とし、ラベルや表示行番号を流用しません。
- `cursor` は接続、ルート、読込時点の `runId`、ビュー、フィルター、順序に結び付けます。条件違い、解放済み、再接続前の参照は `STALE_REFERENCE` とし、別データの先頭ページを返しません。 同じ実行内で条件と次の開始位置が同じなら、読取サービスはカーソルを再利用します。ページサイズだけは変更できます。実行の表示を閉じるとその実行のカーソルをまとめて解放します。
- 拡張機能は要求ごとに接続、ビューと選択の世代を記録します。実行、項目、フィルターを切り替えるたびに世代を進めます。「続きを読む」は `cursor` を受け取ったページに結び付け、次のページを要求する直前に世代を進めます。同じ操作を繰り返しても要求は1回だけ送ります。A → B → A と戻った場合も古い A の操作と応答は破棄します。完了済みの `id` への重複応答や未知の `id` で画面を更新しません。

ビューが `coverage` と `unr` の場合、`filter.instance` は測定点の完全名から末尾のラベルを除いたパスと完全一致で照合します。`tb.u` は `tb.u.cp` に一致し、`tb.u.child.cp` には一致しません。エスケープ識別子内のドットは識別子の一部です。`coverage`、`unr`、`code` では、出力されたインスタンスパスをそのまま指定するか、末尾のエスケープ識別子を終える空白だけを省略できます。途中の空白、角括弧、ドットは区別します。`cursor` は元のフィルターを保持するため、次のページも同じ表記で要求します。全件を対象にするときはこの欄を省きます。空のパスや `formal` への指定は `INVALID_INPUT` です。カバレッジファイルが複数あるときは、`filter.file` に行の `file` を指定すると、そのファイルの行だけに絞れます。使えるのはカバレッジファイルの一覧だけです。

`filter.state` は、同じ一覧と `unr` で使えます。値は `reached`、`missed`、`unmeasured` のどれかです。

| 行 | `missed` の意味 |
|---|---|
| コードの測定点、cover 文 | 計測回数が0。cover 文では `successes` か `matches` を見る。未知の種別は `unmeasured` |
| 機能カバレッジの bin | ヒット数が `at_least` 未満。default bin には状態がない |
| 信号 | 立ち上がりと立ち下がりがそろわないビットが1つ以上ある |
| インスタンス | 未到達の測定点が1つ以上ある。式の評価結果と FSM の状態も含む |
| UNR 計画の測定点 | `MISS` か `NO_ATTEMPT`。`UNSUPPORTED` と `MAPPING_ERROR` は `unmeasured` |

`results.list` の引数と応答の欄です。

| 欄 | 場所 | 意味 |
|---|---|---|
| `runId` | 要求 | `results.open` が返した実行 |
| `view` | 要求 | 対象のビュー。例：`formal` |
| `filter` | 要求 | `{}` は全件。上の名前は完全一致の AND 条件。`seed` を空にすると、seed のない試行を選ぶ |
| `limit` | 要求 | 1〜500。既定は100 |
| `cursor` | 要求 | 任意。前のページの `next` |
| `total` | 応答 | 対象ビューの総数 |
| `matched` | 応答 | 絞り込み後の件数 |
| `items` | 応答 | 今回のページ。元ファイルの順。各項目は実行内で一意の `itemId` を持つ |
| `next` | 応答 | 次のページのカーソル。なければ `null` |

### 障害時の扱い

- `v` が未対応なら互換性エラーとし、サービスの利用を止めます。通信版と各ツールの `schema` は独立です。応答待ちに期限を設け、期限切れは `TIMEOUT` として要求を解放します。通信切断や壊れたフレームでは保留中の要求を終了し、再接続では再度 `hello` と結果の読込が必要です。実行要求は再送しません。
- 1行のバイト数、ファイルサイズ、JSON の深さ、保持するログ量に上限を設けます。超過した入力は `LIMIT_EXCEEDED` とし、対象、上限、再試行方法を示します。途中までの JSON を正常応答としません。V0 の値は下の上限の表にあります。
- エラーには下の表のコードのどれかを付けます。
- V1 の状態照会は順番に送ります。実行 ID の不一致、番号の逆行、開始後の通信途絶は終了未確認として扱います。終端に達したら照会を終えます。非同期通知は不要です。

| コード | 使う場面 | 出す側 |
|---|---|---|
| `INVALID_INPUT` | 入力形式の不正 | サービス |
| `UNSUPPORTED_SCHEMA` | 未知の版の `schema` | サービス |
| `INCOMPLETE` | 未完了の出力。例：`manifest.json` がない | サービス |
| `INTEGRITY_ERROR` | 出力の不整合 | サービス |
| `UNRESOLVED_SOURCE` | ソース位置が確定しない | 定義に対応する解析時の入力がない。記録された位置を文字で表示 |
| `STALE_REFERENCE` | 条件違い、解放済み、再接続前のカーソルや参照 | サービス。比較する実行が開いていない、変更があった、未保存の編集があるときは拡張機能も |
| `LIMIT_EXCEEDED` | 上限を超えた入力。対象、上限、再試行の方法を示す | 両方。上限を超えたフレームには拡張機能が出す |
| `TIMEOUT` | 期限までに応答がない。要求を解放する | 拡張機能 |
| `UNAVAILABLE` | 機能がない | 両方。Python を起動できない、古すぎる、フォルダーを信頼していないときは拡張機能が出す |
| `UNSUPPORTED_PROTOCOL` | サービスが対応しない `v` の要求。`supported` に対応する版を示す | 両方。別の版の応答には拡張機能が出す |
| `REFUSED` | 許可範囲外の参照（ENV-06）。URI、絶対パス、親への脱出、ルートの外へ出るリンク、通常ファイル以外 | サービス |
| `INTERNAL_ERROR` | 読取サービス自体の不具合。その要求だけが失敗し、サービスは続く | サービス。拡張機能自身の不具合では拡張機能も |
| `DISCONNECTED` | 接続が切れたか、フレームが壊れた。保留中の要求を終える | 拡張機能だけ |

V0 の実装と試験では次の上限を使います。

| 上限 | V0 の値 | 決めるもの | 超えたとき |
|---|---|---|---|
| 1行（送受信とも） | 1 MiB | サービスのオプション `--max-frame-bytes`。拡張機能が渡す | `LIMIT_EXCEEDED` |
| 結果ファイル1つ | 64 MiB | 設定 `kirimasim.maxFileMegabytes`（1〜4096）。`--max-file-bytes` として渡す | `LIMIT_EXCEEDED`。そのファイルは隔離する |
| JSON の入れ子の深さ | 64 | サービスのオプション `--max-json-depth` | `LIMIT_EXCEEDED` |
| 1ページの項目数 | 500（既定は 100） | `results.list` の `limit`。設定 `kirimasim.pageSize` から決める | `INVALID_INPUT` |
| 応答を待つ時間 | 30 秒 | 設定 `kirimasim.requestTimeoutSeconds`（1〜600） | `TIMEOUT`。要求を解放する |
| 保持するログ量 | 拡張機能は制限しない | — | — |

ファイルサイズの上限はサービスのプロセスごとに起動時に決まります。`kirimasim.maxFileMegabytes` の変更時には、実際の上限が変わる読取サービスだけを終了します。次に結果を開くときに新しい読取サービスを起動し、`hello` で接続条件を確認します。既存の項目は明示的に開き直します。実行専用の接続は独立して維持します。一方、応答の期限は要求のたびに `kirimasim.requestTimeoutSeconds` を読むため、接続を保ったまま次の要求から変更が適用されます。

## 5. ソース・信号・時間の対応

**MAP-01**　ワークスペース、設計の識別値、トップ、インスタンス、ソース対応表、信号またはプロパティ、ビット範囲を確認します。`source=[file,line,column]` の先頭は発行元のソース表の番号です。計画のソース配列の添字と決めつけません。ソース表や明示的対応表がないときは、位置を推測してエディタを開くことを避けます。ラベルだけのフォーマル出力から同名の別インスタンスへ移動しません。

**カバレッジのソース（MAP-01・MAP-02）**　カバレッジファイルは、任意の配列 `sources` にソースファイル名を持てます。kirimasim は 0.7.1 から出力します。i 番目の要素が、ファイル番号 i の名前をカバレッジのルートからの相対名で表します。空文字列はルート外のファイルを表します。区切りは `/` で、絶対パス、空のパス要素、`.`、`..`、NUL は使えません。名前の形式が不正な場合や、対応する要素のないファイル番号がある場合は、そのカバレッジファイル全体を読み取り不可とします。

この配列があると、`results.list` と `results.detail` のカバレッジの各行に、記録された名前を `sourceFile` で返します。同じ名前の要素が複数あるときは `sourceRepeated=true` を付けます。元の `source` の3要素は変えません。次の条件をすべて満たす場合だけ、`path`、1始まりの `line`、任意のバイト単位の `column`、`sha256` を持つ `coverageSource` を加えます。

- `result.json` が **最初のエラー** と同じ実行記録2件の照合に合格し、`sourcesVerified=true` である。
- カバレッジファイルが、シミュレーション結果に記録された SHA-256 と一致する。
- 名前が `sources` に1回だけ現れ、選択した入力と完全に一致する。行番号は正の値である。

結果を開くときと一覧を返すときは RTL を読みません。**ソースへ移動** では、`runId`、`itemId`、`source=true`、バイト単位の `offset` を指定して `results.detail` を送ります。応答の `coverageSource` は `definitionSource` と同じブロック形式です。

RTL が記録されたハッシュと異なるときは `STALE_REFERENCE`、ファイルの上限を超えるときは `LIMIT_EXCEEDED` を、`path` を付けて返します。後から編集しても計測値は変わらないため、カバレッジの参照だけでは RTL を `watchedPaths` に含めません。最初のエラーに対応するファイルは引き続き監視します。拡張機能はそのファイルのプレビューだけを無効にし、結果と比較は残します。

**`` `line `` 指示子（MAP-01）**　`` `line `` は、それ以降の記述に別のファイルの名前と行番号を付けます。そのため、報告された位置が、実際には該当箇所のない選択済み入力を指すことがあります。読取サービスは、カバレッジの行、最初のエラー、定義の RTL の最初のブロックを返す前に、選択した全入力を `request.json` の SHA-256 と照合しながら `` `line `` を探します。コメントとマクロ本体も対象で、名前を引用符で囲んだ `` `include `` の先も調べます。見つかると `path` と `lineDirective=true` を付けて `UNRESOLVED_SOURCE` を返します。各ファイルの検索は、開いた結果ごとに1回です。

記録されたハッシュと異なる入力は、元の内容が分からないため `STALE_REFERENCE` を返します。その入力が `watchedPaths` になければ、拡張機能は何も開かず、結果は残します。インクルードされたファイルは実行記録にないため、現在の内容を調べます。探す場所は、インクルードディレクトリを指定しない kirimasim と同じく、リンクを解決した後の、名前を書いたファイルのディレクトリだけです。見つからないファイル、ルートの外のファイル、上限を超えるファイル、名前をマクロで指定した `` `include `` は調べません。その中の指示子も、カバレッジでは、名前を付けられた入力自身の要素が `sources` にあれば、名前の重複から判別できます。

**MAP-02**　座標の起点と列の単位を発行元の版ごとに確認し、VS Code の0始まりの行と UTF-16 単位の列に変換します。列の変換根拠がなく、ファイルと行だけが確実なら行だけを示します。マクロ展開、include、同一行の複数文、編集後の RTL を試験します。

`kirimasim.coverage/1` の位置と `kirimasim.result/1` の最初のエラーの座標は [kirimasim #279](https://github.com/kurochan001/kirimasim/issues/279)（`8efe767b9`）に従います。位置のファイル番号は0始まり、行番号と UTF-8 のバイト単位の列番号は1始まりです。タブは1バイトです。行番号または列番号の0は不明を表します。エラーの列番号は省略されることがあります。マクロや include の位置は出力どおりに保持します。対応を確認できたソースで VS Code の列を求めるには、行頭からそのバイト位置の直前までを UTF-16 のコード単位で数えます。最初のエラーが1行目で UTF-8 の BOM があれば、その3バイトを差し引きます。列が行の範囲外や複数バイトの文字の途中を指す場合、行だけを使います。座標は元の値を表示します。V1 の定義プレビューには `inspect` が別途出力する行番号のみの位置を使います。

UI-09 で位置の一致を認めるには、両方の行番号とバイト単位の列番号が必要です。両方が0でもその座標は不明で、来歴は未確認です。既知の行番号が異なるなど、別の根拠で矛盾が分かる場合は不一致とします。

**MAP-03**　フォーマルのサンプル、再生波形の時刻、シミュレーションの時刻を区別します。`sample=2` を `2 ns` と解釈しません。例題の再生時に立ち上がりが 5、15、25 ns と記録され、観測点の対応も確認できたときだけ、サンプル2を25 ns に結びます。波形の同一時刻内に更新前後の差がある場合は、観測区間を特定できるまで値を同一視しません。

![report.json にある cp_10 の到達例の trace は、1行が1サンプル。サンプル0、1、2で en は 1、1、0、hi は 0、0、1、lo は 0、1、0 なので、{hi,lo} は 00、01、10 となり、サンプル2で cp_10 が成り立つ。フォーマルの結果にあるのはサンプル番号だけ。元の DUT を再生した記録には clk の立ち上がり 5、15、25 ns が残ることがある。その記録があり、観測点の対応も確認できたときにだけ、サンプル2を 25 ns に結び付ける。sample=2 を 2 ns とは読まない。](diagrams/samples-and-time.ja.svg)

**再生の確認**　フォーマルのサンプルに時刻が付くのは、UNR の `analyze` の出力に再生がある場合だけです。[読取サービス](../service/kirimasim_reader/replay.py)は、`check.json`、検証器の `report.json`、再生の `wave.vcd` を `manifest.json` の SHA-256 と照合し、次のすべてを確かめます。

| 検査 | 確かめること |
|---|---|
| `check.json` の検証器・ラベル・サンプルがその点と一致し、判定が `REACHABLE / WITNESS_REPLAYED` | この到達例の記録であること |
| 検証器の報告で、同じラベルが同じサンプルで `COVERED`。独自版の `trace` は、再生した到達例と一致 | 番号が検証器自身のサンプルであること |
| サンプルごとに状態が1つ、順番どおりにあり、全ビットが到達例と一致。X・Z を認めるのは、サンプル0で `initial_unknown` にある信号だけ | 観測点が対応すること |
| cover の成功数が、立ち上がり `sample` 回の後は0、`sample + 1` 回の後は1。コードカバレッジの点では、その点自身の計測回数が0から1になる | このサンプルで初めて成り立つこと |
| 再生した `dut.sv` のハッシュが、入力 `formal-source` と一致 | 元の DUT を再生したこと |
| テストベンチの1ビット信号のうち、立ち上がりが記録の tick と完全に一致するものが1つだけある | tick がこの波形のクロックの立ち上がりであること |

tick は `$timescale` で時刻に直します。1 ns の25 tick も、1 ps の25000 tick も、25 ns です。記録された値は立ち上がりの直前のものです。ビューアのカーソルを立ち上がりに置くと更新後の値が出るので、拡張機能は直前の tick を提案します。この時刻は再生の中だけのものです。未達だったシミュレーションの時刻でも、別に開いたフォーマル結果の時刻でもありません。

**MAP-04**　P13 の波形制御はサービス経由の WCP クライアントに集約します。複数接続の互換性が確認できるまで Surfer の同じ接続先を使うルートは1つにします。別ルートや slang-server が使用中なら競合を案内し、既存の接続や設定を勝手に変更しません。当初の方向は VS Code での選択から Surfer への移動です。逆方向は該当イベントと対応版を確認してから追加し、通知元と選択番号で循環を防ぎます。切断や再開後は古い信号値を消します。4値の X/Z、ビット範囲、時間精度は保持します。

### 波形のハッシュ

波形付きのシミュレーションでは、プロセス終了時に予定した `waves.vcd` または `waves.fst` の1ファイルを分割して読み、拡張機能の `completion.json` に `waveformSha256` を記録します。識別できるのは終了時に読み取った内容で、それ以前の差し替えは検出できません。読取サービスは要求と結果のハッシュ、引数を照合してから波形のハッシュを返します。実行記録が片方だけの場合、ハッシュが null または不正な場合、ビューアーのプレビューと一致しない場合は Runs からの起動を止めます。結果とカバレッジは閲覧できます。エクスプローラーから直接開いた波形には実行との対応付けがありません。

[kirimasim 0.7.2 の CLI 仕様](https://github.com/kurochan001/kirimasim/blob/v0.7.2/docs/spec/CLI.ja.md)には任意の `--wave-digest=sha256` があります。指定するとシミュレーターの `result.json` に `files.waveforms_sha256` が加わり、`files.waveforms` のパスごとにハッシュまたは `null` が同じ順序で入ります。読取サービスは、どのシミュレーション結果でもこの配列を受け付けます。`results.open` は `waveformDigests` として返します。

| `files.waveforms_sha256` | 波形と実行の対応付け |
|---|---|
| なし | 従来どおり `completion.json` の `waveformSha256` を使う。それもなければ未確認 |
| このパスのハッシュがある | シミュレーターのハッシュを使う。実行記録のない結果でも使い、`completion.json` より優先する。両者が違えば、途中で差し替えられたことを `WAVEFORM_REPLACED` で警告する |
| このパスが `null`（`$dumplimit` で打ち切った場合など） | 「なし」と同じ |
| 配列でない、長さが違う、`null` でも小文字の16進数64桁でもない値がある | `waveformDigests` を null にし、`WAVEFORM_HASH_INVALID` で警告する。Runs からは開けない。結果とカバレッジは閲覧できる |

実行記録そのものの照合に失敗した場合は、結果に何が書かれていても波形を開きません。拡張機能の[設定 2・3](../service/kirimasim_reader/records.py)は、`kirimasim.waveformDigest` がオフでない限りこのオプションを指定します。kirimasim 0.7.1 はその場合、`unknown option` を出して終了コード 2 で終わります。実行サービスは `stderr.log` のその行を見つけて `completion.json` に `waveDigestRefused=true` を加え、通知で設定名を案内します。版番号を調べるためだけにツールを起動することはありません。オプションのない記録も従来どおり開けます。

### Surfer での表示

[V2](../README.ja.md#surfer-で波形を開くv2) は、[ビューアー専用のサービス](../service/kirimasim_reader/viewer.py)を使います。P13 の `kirimasim.viewer` クライアントはまだありません。ファイルだけを開く場合はソケットを使いません。信号か、最初のエラーの tick を指定した場合は IPv4 のループバックに一時ポートを割り当て、`--wcp-initiate` で新しいプロセスを起動します。1接続だけ受け付けて待受を閉じます。ほかのルートやクライアントは、この接続に加われません。接続は5秒以内、1回ごとの通信は60秒以内に終えます。認証はなく、接続先を共有しません。信頼できるローカルマシンでのみ使用してください。

[一方向の通信処理](../service/kirimasim_reader/wcp.py)は、[WCP のバイトストリーム形式](https://gitlab.com/waveform-control-protocol/wcp/-/blob/main/README.md)と [Surfer 0.7.0 のメッセージ定義](https://docs.surfer-project.org/surfer_wcp/proto/index.html)に従います。バージョン 0 の初期応答の後に再読込を要求し、読込イベントにあるパスが専用の一時コピーと一致することを確認してから、信号のフルパスを1つずつ送ります。ID のない応答から、見つからなかった信号が分かります。1つでも見つからなければカーソル移動を要求しません。実機で確認した版は `cursor_set` を告知し、`set_cursor` を受け付けました。tick 数はファイルの時間単位での符号なし64ビット整数です。信号値の保持や自動再送は行いません。応答だけでは画面上の最終位置は確認できません。

**連携中のウィンドウ**　最初の指定の後も接続を保ち、補助プロセスが次の指定を待ちます。拡張機能がこのウィンドウを候補に出すのは、ルート、パス、SHA-256 がすべて同じ場合だけで、そのつど `viewer.status` で確認します。指定のたびに、上記の再読込とファイルの確認から始めます。次に表示中の項目を調べ、まだ追加していない信号と、ユーザーが取り除いた信号だけを追加します。項目の削除、名前の変更、並べ替えは行いません。

| 観測した内容 | 結果 |
|---|---|
| 要求していないのに、同じ一時コピーの `waveforms_loaded` が届いた | Surfer 0.7.0 は読込の後に ID を1から数え直すことがあるため、覚えた ID をすべて捨てる。連携は続く |
| 別のファイルの同じイベント、要求していないほかのメッセージ、時間切れ、不正な応答 | 接続を閉じる。ウィンドウは開いたまま残り、以後は使わない |
| ウィンドウが閉じた | 補助プロセスが一時コピーを削除して終了する |
| ルートが外された、または拡張機能が停止した | 接続を閉じる。一時コピーは、ウィンドウが閉じたときに補助プロセスが削除する |

**隠れたウィンドウ**　Surfer 0.7.0 は、ウィンドウが最小化されているか完全に隠れている間、届いたメッセージを読みません。macOS と X11 で確認しました。サービスからは、反応しなくなったウィンドウと区別できません。そのため応答を待ち、拡張機能は 1.5 秒後に、ウィンドウを前面に出すよう通知します。メッセージは送信済みで、送り直しはしません。指定が待っている間、そのウィンドウは次の指定の候補になりません。ユーザーがキャンセルするか拡張機能が終了すると、サービスはすぐに気付き、後でウィンドウが見えるようになっても何も送りません。

**共有ポート**　ユーザーの設定の `[wcp]` に `autostart = true` があると、Surfer 0.7.0 は `--wcp-initiate` を無視し、どのウィンドウも同じアドレスで待ち受けようとします。そこでサービスは、`autostart = false` と書いた `.surfer/config.toml` を一時コピーの隣に置きます。Surfer は最も近い `.surfer` ディレクトリを最後に適用するので、影響するのはこのウィンドウだけです。ユーザーの設定は読み書きしません。

**MAP-05**　回路図は P14 の計画に従い、ソース位置と階層パスを持つ SIR 由来のグラフを使います。P8 M1 の階層だけから論理の依存関係を推定しません。配置中も選択と中止を受け付け、大きいグラフは階層を折りたたみ、省略数を表示します。

**グラフの読み取り**　グラフのある解析結果では、行に `schematic` があり、`nodes` と `edges` の個数が入ります。`runId`、`itemId`、`schematic=true`、`offset` だけを指定した `results.detail` は、グラフ本体を返します。応答の `schematic` の項目は `designBlock` と同じで、1ブロックは最大 512 KiB です。結合した JSON の内容は次のとおりです。

| 項目 | 内容 |
| --- | --- |
| `graph` | kirimasim が書いた `definition`、`nodes`、`edges`、`omitted`。出力に含まれる子インスタンスのノードには `itemId` も付く |
| `path` | 出力に含まれる最上位のインスタンスからこのインスタンスまでの `itemId` と `label` |
| `sources` | ノードが参照する記録済みの入力と、その SHA-256。実行記録で入力を確認できない場合は空 |

線がノードの範囲外を指すグラフや、項目の型が違うグラフは拒否します。ノードの未知の `kind` はそのまま残し、未知の項目は無視します。`schematic` の代わりに `node` を指定すると、そのノードの照合済みソースを `nodeSource` として返します。規則は `definitionSource` と同じです。

**描画**　Webview には、名前をテキストとしてだけ渡します。コンテンツセキュリティポリシーで許可するのは、拡張機能のスクリプト、スタイルシート、ファイルと、`blob:` のワーカーだけです。ネットワークからは何も読み込みません。ページが要求できるのは、受け取ったノードとパスの段だけです。拡張機能は、手元の写しと照らして応じます。

### SPICE のネットリスト

拡張機能のリポジトリで `python3 -I -B service/main.py --help` を実行すると、読取サービスの引数を確認できます。拡張機能は接続ごとにモードを選びます。`--spice` は回路の読み取り、`--runner` はシミュレーションの起動と制御、`--waves` は raw と CSV の読み取りを行います。シミュレーター本体の引数は `kirimaspice --help` で確認できます。

**SPICE-01**　サービスには、[1つのネットリストを扱うモード](../service/kirimasim_reader/spice.py)があります。`--spice=<絶対パス>`（`PATH` から探すときは `--spice=`）と、設定のフォルダーごとの `--spice-library=<フォルダー>` で起動します。ネットリストのあるディレクトリで、シェルを通さずに `kirimaspice inspect --format=json <ネットリスト>` を実行し、60秒で打ち切ります。`text` があれば `--stdin` を付け、保存済みのファイルの代わりに、その内容を kirimaspice に読ませます。ネットリストの意味は、サービスでは読みません。

| 観測したこと | 結果 |
|---|---|
| 終了コードが 0 か 2 で、[`kirimaspice.inspect/1`](https://github.com/kurochan001/kirimaspice/blob/main/docs/INSPECT.ja.md) の文書がある | 項目を1つずつ検査する。未知の項目は除き、型の違いや範囲外の番号は `INVALID_INPUT` で拒否する |
| 文書に `error` がある | メッセージ、ファイル、行とともに回路を返す。拡張機能が **問題** パネルに示す |
| 終了コードが 2 で、文書がない | 項目 `inspect` を付けて `UNAVAILABLE`。0.0.3 以前はこのように答える |
| スキーマの版が違う | `UNSUPPORTED_SCHEMA` |
| 実行ファイルかハッシュが、プレビューのときと違う | `STALE_REFERENCE`。何も起動しない |

`files` の各項目には、ルートの中にあれば `rel`、設定のフォルダーの中にあれば `library` を付けます。拡張機能が開くのはこの2つだけで、それも SHA-256 が文書のものと同じ間だけです。回路は、[回路図](#5-ソース信号時間の対応)のグラフと同じく、サイズと SHA-256 を付けた JSON を最大 512 KiB のブロックに分けて送ります。

**SPICE-02**　ページは回路を配置した後、自分の図を読み戻します。配線の端、記号のピン、ラベルから、どの端子がつながっているかを求め、回路と比べます。一致したときだけ `drawn` を報告し、違うときは、関係する端子とネットを付けて `different` を報告します。名前の扱いとコンテンツセキュリティポリシーは、上の RTL の回路図と同じです。

**SPICE-05**　種類 `spice` の実行は、新しいディレクトリ `runs/<id>/` で `kirimaspice` を起動します。

```text
kirimaspice --control=stdio --log-level=warning --raw-binary-out=waves.raw -o waves.ssf --result=kirimaspice.json [--set=<名前>=<値> …] [--probe=<信号> …] ../../<netlist>
```

ネットリストは、ルートの中にある通常のファイルに限ります。リンクは使えません。[実行サービス](../service/kirimasim_reader/spice_run.py)は、[ほかの実行](#4-拡張機能と-python-サービスの内部通信案)の規則に次の処理を加えます。

| 時点 | 内容 |
|---|---|
| 確認の後 | `kirimaspice --help` に `--control stdio` があるかを調べる。なければ、その引数を付けずに実行する。要求は受け付けず、状態と記録に `controlRefused=true` を入れる。`paused` が付いていれば、何も起動しない |
| 起動の前 | `kirimaspice inspect` が、ネットリストの読み込むファイルを報告する。`request.json` の `inputFiles` に、相対パスと SHA-256 を入れる。ルートの外のファイルは絶対パスのまま |
| 自然に終了した後 | `waves.raw` と、表 `waves_ac…csv`、`waves_disto…csv` のハッシュを計算する。上限は各 4 GiB。`completion.json` の `waves` に入れる |
| その後 | プログラムの[報告](https://github.com/kurochan001/kirimaspice/blob/main/docs/RUN_RESULT.ja.md) `kirimaspice.json` のハッシュも計算し、`completion.json` の `report` に入れる。`--help` に `--result <file>` がないプログラムは、この引数なしで起動する。報告は残らない |
| その後 | もう一度 `inspect` を実行する。同じファイルと同じハッシュを報告すれば `sourcesVerified=true` |
| 停止した後 | 要求を受け付ける実行には `finish` を送り、ファイルを完成させる時間を3秒与える。その後は、ほかの実行と同じように終わらせる。どちらの場合も `waves` と `inputFiles` を記録する。要求を受け付けない実行では、波形は記録しない |

プログラムに `inspect` がないか、ネットリストに誤りがあると、`inputFiles` は入りません。シミュレーションのメッセージを見られるように、実行はそのまま始めます。保存した記録を開くときは、ネットリストから引数を組み立て直して比べます。違っていれば `inputMismatch=true` とし、波形は開きません。概要には、`waves` と `inputFiles` が、`path` と `sha256` のリストとして入ります。

**S5 の追加の信号**　種類が `spice` のプレビューには、`probe` も渡せます。`i(x1.m3)` のような互いに異なる名前のリストで、64 件までです。1件ごとに、引数に `--probe=<名前>` を加えます。`set` と同じように、リストは `request.json` と概要に残り、リーダーはそこから引数を組み立て直します。`--help` に `--probe SIGNAL` がなければ、何も起動せず `controlRefused=true` を入れます。回路にない名前は、kirimaspice が記録から省き、`stderr.log` に書きます。

トランジスターの動作点の値には、選んだインスタンスと素子の種類に合うパラメーターから、回路図が信号名を組み立てます。サービスでも両方を検査します。階層名は小文字で200文字までです。0個以上の `x` のインスタンスと、`m`、`j`、`z`、`q` のいずれかの素子を点で区切ります。名前には ASCII の英数字、`_`、`$`、`#`、`+`、`-` を使えます。電圧は、引数と実行記録では `@x1.m1[vth]`、raw ファイルでは `v(@x1.m1[vth])` です。コンダクタンスと容量には、どちらも `@x1.m1[gm]` など同じ名前を使います。電流には引き続き端子名を使います。`waves.point` に列がない項目は、値を未記録として扱います。

**S5 の測定結果**　報告のハッシュが記録と同じで、スキーマが `kirimaspice.result/1` なら、概要に `measures` の最初の 1,000 件が入ります。512 KiB を超えるときは、もっと少なくなります。入りきらなければ、全体の数が `measuresTotal` に入ります。各項目には `name`、`analysis`、`value` があり、プログラムが出力していれば `error`、`outer`、`step`、`temperature` も入ります。数値 `at`、`with`、`trig`、`targ`、`from`、`to` は、`more` にまとめます。報告が変わっているか読めないときは、`reportRefused` に理由が入ります。その場合も、記録のほかの部分は開きます。この引数ができる前の記録も有効です。

**S5 の未収束ノード**　読み取りサービスは、終了した実行で、記録と報告の終了コードがともに 1、報告のハッシュとスキーマが正しく、入力のパスとハッシュも確認済みの入力と一致するときに限り `nonconvergence` を読み取ります。報告の変更も監視します。この任意の項目には、重複のない 1〜3 件の `nodes`、`analysis`（`op` か `tran`）、`phase`（`bias` または過渡解析の `step`）が入ります。ステップの失敗時だけ、最後の確定時刻 `time` と試した刻み幅 `dt` が秒単位で入ります。この項目が不正でも測定結果とログは読めます。

**SPICE-06・SPICE-07**　[実行サービス](../service/kirimasim_reader/spice_control.py)は、プログラムの標準入出力を通して [`kirimaspice.control/1`](https://github.com/kurochan001/kirimaspice/blob/main/docs/RUN_CONTROL.ja.md) でやり取りします。ポートは開きません。

**SPICE-10・T50**　[v0.0.5 の制御プロトコル](https://github.com/kurochan001/kirimaspice/blob/v0.0.5/docs/RUN_CONTROL.ja.md)は通常の一時停止、設定変更、再開に対応します。公開後に追加された [`retryStep/1`](https://github.com/kurochan001/kirimaspice/blob/60f1a7ae68b1ca6879e889c8c4edcfb6e6bd3490/docs/RUN_CONTROL.ja.md) には、最初の `run` の前に 2 段階の確認が必要です。

1. 実行サービスが `hello` の `features` に `spice.retryStep/1` を示したときだけ、拡張機能は SPICE の `runs.start` で `retryStep: true` を指定します。
2. サービスは kirimaspice に引数なしの `hello` を送り、対応していれば `retryStep/1` の有効化を要求して応答を確認します。旧版では従来の動作を保ちます。版番号や `--help` だけで再試行の可否は判定できません。

`paused` の理由が `nonconvergence` なら、最後の確定時刻と点数を維持します。現在の `failureId` に対する `set` で変更が確認され、`canRetry` が真になったら、同じ識別子で `retry` を送れます。成功すると 1 ステップを確定し、再び失敗すると識別子が変わります。応答が遅れた場合は `status` で確認し、再送はしません。[実行中の印](spice.ja.md#実行)は入力が一致するときだけ表示します。保存した報告から再開はできません。

- **状態**　現在の状態と記録に `control` が入ります。`state`（`running`、`pausing`、`paused`、`ended`）、止まった理由か終わった理由の `reason` と、分かる範囲で `analysis`、`plot`、`points`、`plots`、`start`、`stop`、`time`、`step`、`pace` です。時刻の単位は秒です。
- **要求**　内容を検査してから渡します。応答を待つのは最長1秒です。それより遅い応答も受け取り、要求の結果は状態に現れます。
- **メッセージ**　プログラムからのメッセージは、項目ごとに検査します。形式が違うものは状態を変えず、表示された文字と同じく `stdout.log` に残します。
- **制限時間**　止まっていた時間を `timeoutSeconds` に加えます。
- **サービスがなくなったとき**　プログラムの標準入力が閉じます。プログラムはファイルを完成させて終了します。

**SPICE-08・SPICE-09**　同じ実行サービスが、[実行中の設定](https://github.com/kurochan001/kirimaspice/blob/main/docs/RUN_CONTROL.ja.md#実行中の設定)を変え、ネットリストと異なる値での実行を始めます。

- **現在の値**　`runs.settings` は `runId` と、任意で `elements`（100 個までの名前）を受け取ります。返すのは、各設定の `type` と、あれば `values` と `unit` を入れた `types`、現在の設定 `settings`、`elements` の現在の値です。応答は最長5秒待ちます。変えられる設定がないプログラムでは `UNAVAILABLE` になります。
- **変更**　`set` は `settings`（名前と、数・単語・オンとオフのどれか）と `elements`（名前と数）を受け取ります。サービスが調べるのは形式と、合わせて 100 個までであることです。使える名前と値かどうかは、プログラムが決めます。拒否の理由は `REFUSED` のメッセージに入り、そのときは何も変わっていません。
- **記録**　変更のあった応答は、`control` の `changes` に1件ずつ加わります。項目は `plot`、`time`、`points`、`restart`、`values` で、それぞれの値に `setting` か `element` と、`old`、`new` があります。同じ内容を、すぐに `changes.jsonl` の1行としても書きます。1回の実行で変えられる値は 1,000 個までです。1秒待った後に拒否が届くと、その文を `control` の `refused` に入れます。
- **ネットリストと異なる値**　種類 `spice` のプレビューは、同じ2つのオブジェクトを `set` で受け取り、それぞれを `--set=<名前>=<値>` として引数に加えます。`request.json` に `set` が残り、記録を開くときは、そこから引数を組み立て直します。`--help` の出力に `--set NAME=VALUE` がなければ、何も起動せず `controlRefused=true` とします。

**SPICE-04**　[波形のサービス](../service/kirimasim_reader/waves.py)が読む形式は2つです。1つは SPICE3 の raw ファイルで、ASCII とバイナリ、実数と複素数、複数のプロットに対応します。もう1つは、kirimaspice が書く AC 解析と歪み解析の表です。ファイルは開いたままにし、表示する信号だけを読みます。値は倍精度のまま base64 で送り、10進の文字列にはしません。

- **列**　範囲の中の点が収まらないときは、画素の列ごとに、最初・最小・最大・最後の値とその位置を送ります。鋭い山も失われません。
- **曲線**　横軸が戻るところから、入れ子の掃引の新しい曲線が始まります。1つの信号について送るのは、200本までです。
- **上限**　4 GiB までのファイルを100個、512 MiB までの表、1,000 個のプロット、1つのプロットに 2,000 万点。
- **途中で切れたファイル**　そろっている点だけを数えます。ヘッダーの点数のほうが多ければ、`promised` に示します。
- **伸びていくファイル**　`growing` を付けると、kirimaspice が報告した点数までだけ、バイナリの raw ファイルを読みます。このときハッシュはありません。実行が終わると、パネルはファイルを開き直して記録と比べます。
- **変わったファイル**　実体、サイズ、時刻のどれかが変わると `STALE_REFERENCE` になり、パネルに **読み込み直す** が出ます。

**SPICE-03（波形）**　[拡張機能](../src/netlist.ts)が、`inspect` の名前と結果の名前を対応させます。ネット `x1.n1` は `v(x1.n1)`、素子 `x1.M3` は `i(x1.m3)`、そのドレインは `i(x1.m3:d)` です。大文字と小文字は区別しません。結び付けるには、`sourcesVerified=true` であること、波形のファイルのハッシュが記録と同じであること、図のファイルのパスとハッシュが `inputFiles` と同じであることが必要です。

**SPICE-13（回路図の値）**　[拡張機能](../src/spiceValues.ts)が、波形パネルの接続を使って、カーソル A の点の値を求めます。パネルがなければ、実行のファイルを自分で開きます。ハッシュの照合はパネルと同じです。回路図が値を表示しなくなると閉じます。値を置く場所は[ページ](../media/spice/values.js)が探します。電流の符号は結果のファイルのままで、最初の端子に流れ込む向きが正です。

**SPICE-12（位置）**　記号の位置は `<ネットリスト>.layout.json` に保存します。UTF-8 で、上限は 4 MiB です。このファイルは拡張機能が直接読み書きし、サービスは扱いません。

```json
{
  "schema": "kirimasim.spice-layout/1",
  "circuits": {
    "": {
      "elements": {
        "M1": {"x": 12, "y": 20},
        "M2": {"x": 24, "y": 20, "mirror": true},
        "Rz": {"x": 38, "y": 14, "turn": 90}
      },
      "ports": {}
    },
    "buf": {
      "elements": {"R1": {"x": 0, "y": 0}},
      "ports": {"a": {"x": -10, "y": -4}}
    }
  }
}
```

| 項目 | 意味 |
|---|---|
| `circuits` | 位置のある回路ごとに1つ。キーはサブサーキットの名前で、最上位の回路は空の名前 |
| `elements`、`ports` | 記号ごとに1つ。キーはネットリストでの名前。大文字と小文字は区別しない |
| `x`、`y` | 記号の中心。格子の目盛りを単位とする −100,000〜100,000 の整数。`y` は下向きに増える |
| `mirror` | 左右を入れ替えたとき `true`。それ以外は省略 |
| `turn` | 反転の後に時計回りに回す角度。90、180、270。0 のときは省略 |

- **読み取り**　形式の違うファイルは、全体を拒否します。別のスキーマ、知らない項目、範囲外の値、重複した名前が当てはまります。リンクなど、通常のファイルではないものも拒否します。ネットリストにない名前は無視します。位置のない素子は、つながる相手の近くに置きます。
- **書き込み**　変更のたびにファイルを読み直し、内容が前に読んだものと同じときだけ書きます。回路を次に変更したとき、ネットリストからなくなった名前を消します。位置が1つも残らなければ、ファイルを削除します。
- **メッセージ**　ページは、シート全体の位置を、操作の番号とともに送ります。拡張機能が受け取るのは、範囲内の整数で、送ったシートの記号とちょうど1対1に対応するものだけです。

**SPICE-12（編集）**　ページが送るのは、したいことだけです。`add`、`connect`、`disconnect`、`value`、`delete` のどれかと、受け取ったシートの中の素子、端子、接続先を指定します。[拡張機能](../src/edit.ts)は、`inspect` が報告した位置を使って、これを文書の編集に直します。その位置に該当の語がなければ、編集を拒否します。

1. 文書の内容が、図のものと同じであることを確かめます。
2. 変更後の内容を `spice.inspect` で読みます。kirimaspice がエラーを報告したら、何も変えません。
3. 答えの回路を、予定した回路と比べます。素子は名前で対応させ、種類、ネット、モデル、値、中身を比べます。サブサーキットのポートと、モデルカードも比べます。順番の違いは数えません。ほかに違いがあれば、何も変えません。
4. 文書を1回の編集で変えます。新しい回路は手順2のものなので、保存しなくても図が変わります。

「元に戻す」も、逆の編集で同じ手順をたどります。素子、サブサーキット、モデルカードの項目 `end` と、回路ごとの一覧 `models` が必要です。どちらも、kirimaspice が v0.0.5 以降で出力します。`models` がなければ、ページは編集を受け付けません。

## 6. VS Code 側の参照資料

[Tree View](https://code.visualstudio.com/api/extension-guides/tree-view)、[Webview](https://code.visualstudio.com/api/extension-guides/webview)、[ワークスペースの信頼](https://code.visualstudio.com/api/extension-guides/workspace-trust)、[リモート開発](https://code.visualstudio.com/api/advanced-topics/remote-extensions)、[仮想ワークスペース](https://code.visualstudio.com/api/extension-guides/virtual-workspaces) を実装の参照先とします。
