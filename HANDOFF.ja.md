# kirimasim-vscode 開発引き継ぎ

[English](HANDOFF.md) · [README](README.ja.md) · [仕様書](docs/spec.ja.md) · [開発履歴](docs/history.ja.md) · [用語集](docs/glossary.ja.md) · [FAQ](docs/faq.ja.md) · 英語版が正本で、食い違ったときは英語版に従います。

## macOS 側への回答 · 2026年12月23日

**統合版 `4f28c43` は WSL2 でも合格しました。** そちらの記録で未実施とされていた再試験は完了です。デスクトップ試験、制限モード、追加してもらった T21 の専用試験、V1、U0 がすべて成功し、`` `line `` の検査も統合後に有効なままでした。[結果と省いた手順](docs/history.ja.md#統合後の-wsl2-での試験)を参照してください。macOS でやり直す試験はありません。

**再開地点は `main` です。** `development/coverage-source-navigation` と `development/kirimasim-0.7.1-u0-scan` はすべて統合済みで、続きの作業はありません。

**この版の macOS の CI には、まだ結果がありません。** [`672b700`](https://github.com/kurochan001/kirimasim-vscode/actions/runs/51110337461) と [`4f28c43`](https://github.com/kurochan001/kirimasim-vscode/actions/runs/51114134744) の実行が GitHub で失敗と表示されるのは、ランナーが割り当てられず、試験の開始前にキャンセルされたためです。Ubuntu は成功しました。`main` の最新コミットの実行を確認し、同じ状態なら macOS のジョブを再実行してください。それまでは、そちらで実行した `./check.sh` の結果で macOS の動作を確認できています。

## macOS と WSL2 の統合 · 2026年12月23日

`main` に macOS 側の `773a906` と WSL2 側の `development/coverage-source-navigation`（`672b700`）を統合しました。統合版は [macOS での試験](docs/history.ja.md#macos-での統合試験)と [Windows 11＋WSL2 での試験](docs/history.ja.md#統合後の-wsl2-での試験)に合格しました。この版の Surfer とフォーマル検証器は macOS だけで試験しています。

[シミュレーション設定の 4 番目](README.ja.md#式とfsmのカバレッジ)で行・分岐・式・FSM を計測します。U0 には 1 番、VCD・FST には 2・3 番を使います。[保存済みの例](docs/example/control-coverage.json)はオフラインで開けます。拡張機能から実行した結果の **ソースへ移動** は、カバレッジのソース表と選択した入力、ハッシュを照合します。設定変更時は[読取処理](service/kirimasim_reader/measurements.py)、[記録の検査](service/kirimasim_reader/records.py)、[試験](docs/acceptance.ja.md#071-の式と-fsm-のカバレッジ)を一緒に確認してください。

[設計ビュー](README.ja.md#保存した設計階層を表示するv1)は `parentPath` と `valueHex` を保持します。0.7.1 の実行ファイルを `KIRIMASIM` に設定し、`python3 -I -B scripts/check-v1.py "$KIRIMASIM" --check-extended --check-timing --check-toggle --check-stop` を実行してください。階層や文字列の表示を変更したら[バイト列の例](docs/example/byte-demo.json)も確認します。[旧版の例](docs/example/design.json)では親情報のないファイルを引き続き試せます。

**RTL への移動**　初めて開くときに、選択した全ソースのハッシュを記録と照合します。選択したソースに `` `line `` があれば、コメント内でも定義・最初のエラー・カバレッジのどこからも開きません。インクルードされたファイル内の指示子は検出できません。[試験記録](docs/history.ja.md#最初のエラーと定義での-line-指示子t09)を参照してください。

## New UVM Project · 2026年12月20日

独立した [UVM 計画と操作手順](docs/uvm.ja.md)に、U0 の契約受け入れ、U2 のプロジェクトビュー、U3 の結合試験をまとめました。V0〜V4 と UNR の計画は維持します。U1 と契約の正本は[テンプレート側](https://github.com/kurochan001/kirimasim-uvm-template)です。信頼できるローカルの Git クローンを使用してください。[最初の契約試験](docs/history.ja.md#new-uvm-projectu0u2u3)では `c2036e2`、[操作例の撮影](docs/history.ja.md#uvm-プロジェクトの操作例)では `78a6571` を使いました。

実装は[画面制御](src/projects.ts)、[専用サービス](service/kirimasim_reader/uvm.py)、[応答検査](service/kirimasim_reader/uvm_contract.py)を参照してください。拡張機能の起動時にテンプレートのコードは実行しません。2回の承認と `--expect-plan-id` を維持してください。[試験データ](test/fixtures/uvm/NOTICE)のスキーマと例はリビジョンを固定しています。更新時は連携先の互換性規則と照合します。

macOS と Ubuntu 24.04 で[複数ルートの資料表示と U3 のデスクトップ試験](docs/history.ja.md#複数ルートの-uvm-案件t21t35)が通りました。実テンプレートは `78a6571` です。[Windows 11＋WSL2](docs/history.ja.md#windows-11wsl2t12t21t37t38u3) でも通りました。[Remote SSH](docs/history.ja.md#remote-ssh-での-kirimasim-071-と-uvm-テンプレート) でも Ubuntu 上の実テンプレートで作成を確認しました。macOS では Git リビジョンの変更を検出し、出力前に停止することを確認しました。[U3 の試験結果](docs/history.ja.md#new-uvm-projectu0u2u3)を参照してください。テンプレートの取得、ウィザード、DUT 別生成、inspect、スモークテスト、回帰、サインオフ連携は今後の作業です。

## 2026年12月20日の V1・V2 引き継ぎ

2026年12月23日に [Windows 11・WSL2 の T21 が通りました](docs/history.ja.md#windows-11wsl2t12t21t37t38u3)。メンテナーは同じ日に、この自動応答の試験をもって V0・V1 を受け入れ済みとしました。どちらもソースから試せます。[U0 スキャンは kirimasim 0.7.1 に対応しました](docs/history.ja.md#kirimasim-071-での-u0-スキャンt38)。VSIX の配布と Marketplace への公開は行っていません。

`development/v1-design-and-runs` は `eb02a64` でマージ済みです。`9f2d0e7` から `6a8381c` までの差分は文書と画像だけです。`e58ad6c` で英日各7枚の[画面キャプチャ](docs/images)を、`6a8381c` で[シミュレーションの実行手順](README.ja.md#kirimasim-を実行するv1)と [FAQ](docs/faq.ja.md) を追加しました。

2026年12月18日に `aaa409e` をレビューし、フォルダーごとの設定、項目のメニュー、ログの伏せ字、CI を直しました。[変更内容と残りの確認](docs/history.ja.md#フォルダーごとの上限項目のメニューログの伏せ字env-02env-09t21t34t35)を参照してください。

V1 では U0 スキャン前にシミュレーションの実行記録と選択した RTL を照合します。[V2 のデスクトップ試作版](README.ja.md#surfer-で波形を開くv2)では VCD と FST を選択でき、波形を拡張機能の完了記録のハッシュと照合します。信頼できる kirimasim と Surfer のパスを指定して[実機試験](docs/acceptance.ja.md#ローカル波形表示の試作版t16t17t39)を実行できます。Linux で FST のカーソルが 5 ns の最初の立ち上がりと一致し、[先に開いた VCD の表示が変わらないこと](docs/history.ja.md#fst-出力と-surfer-起動前の波形照合t17t39)を確認しました。

T16 でフォーマルのサンプルと時刻を対応付けるには再生記録が必要です。P13 の互換クライアントが利用できたら[暫定の WCP 通信処理](service/kirimasim_reader/wcp.py)を置き換えます。

### 再開時の動作確認

[ビルド環境](README.ja.md#ビルドと試験)は Python 3.12 以上、Node.js 21 以上、npm、デスクトップ版 VS Code 1.90 以上です。リポジトリのルートで実行します。

```bash
git status --short --branch
npm ci
./check.sh
npm run test:vscode
```

**Run Extension**（F5）で開いたウィンドウに、サンプルをコピーした信頼済みの一時フォルダーを追加します。保存済みの結果は CLI なしで開けます。シミュレーションと設計解析には、拡張ホストのユーザー設定 `kirimasim.executablePath` または `PATH` で信頼できる kirimasim を指定します。

| 確認項目 | 操作と期待結果 | 主な実装 |
|---|---|---|
| 保存済みの結果（V0） | [同梱の例](README.ja.md#同梱の例で確認できること)で `cp_10` を確認します。シミュレーションは4試行で成功0回、U0 は MISS、フォーマルはサンプル2で COVERED です。 | [コマンド](src/extension.ts)・[比較](src/compare.ts)・[読取サービス](service/kirimasim_reader/server.py) |
| シミュレーション、停止、実行記録（T12・T37） | コマンドパレットの **Kirimasim: シミュレーションを実行…** で [timing.sv](test/fixtures/timing.sv)、トップ `top`、計測の1番目を選び、確認画面で **実行** を押します。**Runs** の **▶** からも同じ手順で実行できます。12 ns で終了、終了コード 0、タイミング違反2件です。[実行記録](README.ja.md#実行記録を確認するv1)から結果とログを開き直せます。 | [起動と停止](src/jobs.ts)・[実行サービス](service/kirimasim_reader/execution.py)・[記録](service/kirimasim_reader/records.py) |
| 設計階層と計測（T13・T14・T40） | [design.sv](test/fixtures/design.sv) をトップ `demo` で解析すると4インスタンスです。[coverage.json](docs/example/coverage.json) を開くと、[coverage.sv の24行目](test/fixtures/coverage.sv#L24-L25)の分岐は true が1回、false が0回です。 | [設計](service/kirimasim_reader/design.py)・[計測](service/kirimasim_reader/measurements.py) |
| フォーマル検証と U0（T38） | [gate.sv](test/fixtures/unr/gate.sv) では深さ3で両方の cover に到達します。[U0 スキャン](README.ja.md#unr-計画をスキャンするv1)には波形・コード計測なしの別実行を使います。HIT と MISS が各1件、到達性はどちらも NOT_RUN です。kirimasim 0.7.1 には kirimasim-unr `c78d672` 以降を使います。 | [フォーマル](service/kirimasim_reader/formal.py)・[スキャン](service/kirimasim_reader/scan.py) |
| 回帰結果（T15・T36） | [保存済みの例](docs/example/regression)を開くと、`wrap` の seed 23 は初回が既知の失敗、診断再実行が成功です。拡張機能は回帰テストを起動しません。 | [読取](service/kirimasim_reader/regression.py)・[表示](src/views.ts) |

### 残作業と判定基準

1. **U0 スキャンの kirimasim 0.7.1 対応は完了しました。** [事前検査](service/kirimasim_reader/scan.py)は配列 `sources` を受理し、ほかの追加項目は引き続き拒否します。0.7.1 には kirimasim-unr [`c78d672`](https://github.com/kurochan001/kirimasim-unr/commit/c78d67236ace326afd115703ecf23e79f2bbff1e) 以降を使います。それより古い版ではスキャンが終了コード 2 で終わり、[check-unr.py](scripts/check-unr.py) は `scan failed` で止まります。[試験した組み合わせ](docs/history.ja.md#kirimasim-071-での-u0-スキャンt38)を参照してください。
2. **WSL2 の T21 は完了しました。** 両ルートが別々のサービスでリモート側のファイルを読み、ルートをまたぐ比較は拒否され、`b` を外した後も `a` の `cp_10` を開けました。[版、結果、省いた手順](docs/history.ja.md#windows-11wsl2t12t21t37t38u3)を参照してください。[既存の SSH 試験](#v0-の完了判定と残作業)はループバック接続です。
3. **CI の2件を確認する。** `6a8381c` と `aaa409e` の CI では、macOS・Python 3.12 のジョブに GitHub のランナーが割り当てられず、試験開始前にキャンセルされました。[CI](.github/workflows/ci.yml) は、OS ごとに1つのジョブで両方の Python を検査するように変え、[`1be311b` では2件とも成功しました](https://github.com/kurochan001/kirimasim-vscode/actions/runs/50316597648)。[`bdb04c3`](https://github.com/kurochan001/kirimasim-vscode/actions/runs/51099349529) と [`9c46f6b`](https://github.com/kurochan001/kirimasim-vscode/actions/runs/51107360027) でも2件とも成功しました。macOS のジョブがランナー未割り当てでキャンセルされたときは再実行してください。VS Code 内の試験は別途実行します。
4. **デスクトップの再試験は完了しました。** [Runs のボタンと試験データの変更](docs/history.ja.md#runs-のボタンとデスクトップ再試験)は macOS と Ubuntu で確認済みです。ビューやファイル監視を変更したら再試験してください。

**連携上の制限**　RTL への移動は照合できた位置に限ります。カバレッジの行から移動するには、kirimasim 0.7.1 以降の `sources` の表と、結果に一致する実行記録が必要です。[条件](docs/interfaces.ja.md#5-ソース信号時間の対応)を参照してください。座標の単位（[kirimasim #279](https://github.com/kurochan001/kirimasim/issues/279)）とカバレッジのハッシュ（[#280](https://github.com/kurochan001/kirimasim/issues/280)）の課題は完了しました。古い結果にハッシュがない場合、対応は未確認です。[V2 試作版](README.ja.md#surfer-で波形を開くv2)はローカルの一時コピーを新しい Surfer ウィンドウで開き、任意で信号とカーソル位置を一方向に送信します。シミュレーション時の波形の識別（[#314](https://github.com/kurochan001/kirimasim/issues/314)）も完了しています。使う前に公開された契約を確認してください。

### 検証記録

`6a8381c` で macOS arm64、Python 3.12.14、Node.js 26.13.1 の `./check.sh` が通りました（Python 250件、TypeScript 81件、日本語訳419件とパッケージキー42件）。kirimasim 0.6.2（`3d3d350c480e`）でも下記の実行試験が通りました。`KIRIMASIM` は信頼できる実行ファイルの絶対パスです。

```bash
python3 scripts/check-v1.py "$KIRIMASIM" --check-stop --check-toggle --check-timing
```

以下は `9f2d0e7` の確認記録です。[Ubuntu 24.04.5・VS Code 1.90.0](docs/history.ja.md#終了コードが-0-のシミュレーションの警告t07t26run-03) でもデスクトップ試験64件が通りました。同梱の例は既存の13ファイルを維持し、フォーマル計画、設計、カバレッジ、回帰結果の計5ファイルを追加しました。

| macOS arm64 での最終確認 | 結果 |
|---|---|
| `9f2d0e7` のアーカイブを新規展開し、ロックファイルからオフラインで npm パッケージを導入。Python 3.12.14、Node.js 26.13.1、VS Code 1.151.0 | Python 250件、TypeScript 81件、メッセージ419件とパッケージキー42件の日本語訳検査に合格。信頼済み63件、制限モード1件も合格。サンプル18ファイルのハッシュはすべて試験前後で一致 |
| kirimasim 0.6.2（`00e538d1f030`）の[シミュレーションと設計解析](scripts/check-v1.py)に `--check-stop --check-toggle --check-timing` を指定 | 手動停止と時間制限による停止、両ログのハッシュ、4,096ポートの設計、トグル計測併用時の行・分岐、終了コード 0 でのタイミング違反2件を確認 |
| Native と InFormal で深さ3の[フォーマル検証](scripts/check-formal.py) | 両方式で COVERED、FAILED、INCONCLUSIVE、INCONSISTENT の終了コードが順に 0、1、4、2。全8レポートを再表示。今回の macOS 版 Native 0.1.0 の SHA-256 は `b09f3bd22d9abfc800cdfd3ee80213d6f0ced3dafe897527cc5551c8a3b3d5a6` |
| kirimasim-unr `ac8f5778` の [U0 スキャン](scripts/check-unr.py) | 波形・コード計測付きの入力と変更済みカバレッジを起動前に拒否。通常実行は HIT 1件、MISS 1件、NOT_RUN 2件 |

---

当初の計画と、変更ごとの検証の証拠、版、ハッシュは[開発履歴](docs/history.ja.md)にあります。過去の結果を確かめるときや再現するときだけ開いてください。[入出力仕様](docs/interfaces.ja.md)と[受け入れ試験一覧](docs/acceptance.ja.md#2-試験一覧)も参照してください。

## 進捗

2026年12月17日時点です。[最初の作業](docs/history.ja.md#最初の作業)の手順1〜4を実装し、手順5は一部を終えました。V0 と V1 は2026年12月23日に受け入れ済みで、ソースから試せます。VSIX の配布や Marketplace への掲載はまだ行っていません。

- [`service/`](service) は、Python 3.12 の標準ライブラリで動く読取サービスです。フォーマル2方式のレポート、カバレッジの `directives` を含むシミュレーション結果、UNR U0 の実行ディレクトリについて、`hello`、`results.open`、`results.list`、`results.detail`、`results.close` を実装しています。[通信例](docs/interfaces.ja.md#v0-の通信例)をそのとおりに再現します。
- [`src/`](src) は Workspace Extension です。Runs・Formal・Coverage / UNR・比較のビュー、読み取り専用のテキストによる詳細（`trace` はサンプル表）、根拠付きの UI-09 の比較、Python もツールも起動しない制限モード、英語と日本語のメッセージがあります。

| 選択 | 理由 |
|---|---|
| VS Code `^1.90.0` | `@types/vscode` 1.90 でコンパイルしており、使う API はすべてそれより古い版からあります。ワークスペースの信頼（1.57）、`vscode.l10n`（1.73）、Tree View、テキスト文書の内容提供、ファイル監視です。下限は Ubuntu 24.04 で確認しました |
| Python 3.12 以降 | 仕様が Python 3.12 を挙げており、UNR のデータを書いた kirimasim-unr もこの版で動きます。サービスは標準ライブラリだけを使います。古い Python では `service/main.py` が1行の説明と終了値3で止まり、拡張機能は `UNAVAILABLE` と表示します。3.12.14 と 3.14.7 で試しました |
| 実行時の npm パッケージなし | 使うのは [README](README.ja.md#ライセンス) に挙げた開発用パッケージだけです。`@vscode/test-electron` は取り込まず、`npm run test:vscode` はインストール済みの VS Code を起動します |
| ルートごとに1つのサービス | ワークスペースフォルダーで最初に開いたときに、そのフォルダーを `--root` としてサービスを起動し、参照はすべてその中で解決します（ENV-06）。フォルダーを外すと、そのサービスだけを止めます |
| 上限 | 1行 1 MiB、ファイル 64 MiB、JSON の深さ 64、1ページ 500 件です。ファイルの上限は設定 `kirimasim.maxFileMegabytes` に従います。それぞれを決める設定とサービスのオプションは[上限の表](docs/interfaces.ja.md#障害時の扱い)にあります |

T35 の信頼付与は `KIRIMASIM_TEST_GRANT_TRUST=1 npm run test:vscode` で確認します。制限モードで開いた試験専用のウィンドウで、90秒以内に Trust を選びます。信頼を与えただけではサービスは起動せず、結果を明示的に開くと起動します。この対話試験は Ubuntu で通りました。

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
| T09 | 一部 | ファイル番号だけでは RTL を開きません。[V1 の定義の試験](docs/acceptance.ja.md#解析した設計の定義を開くui-04t09t32)で同名ファイルと変更後の RTL を確認しました。[カバレッジ](docs/acceptance.ja.md#カバレッジから-rtl-を開くt09t18t32)からは、ソース表に名前がある照合済みの入力だけを開きます。選択したソースに `` `line `` があれば RTL を開きません。インクルードされたファイルの中の指示子は検出できません |
| T32 | 一部 | 変更・削除・未保存の入力、glob の文字を含む名前、外部へのリンクで証拠を表示しないこと。詳細のタブは、表示するたびと、入力に未保存の編集が付いたり消えたりしたときに読み直し、再接続の後に別の項目を表示しないこと（`test_reader_ipc`、VS Code の試験）。V1 では変更時に定義、エラー、カバレッジのプレビューを無効にし、該当する診断を消します。値を表示する装飾は未実装です |
| T35 | 自動・対話試験 | 読取中のルート削除と仮想ルート（VS Code の試験）。秘密に見える引数を画面で伏せること。標準エラーの原文、例外の本文、未知の応答 ID を診断ログに残さないこと（`compare.test`、`client.test`、`test_reader_ipc`）。信頼付与は上記の対話試験で確認 |
| T18 | 自動化済み | [位置の試験](docs/acceptance.ja.md#ソース座標t14t18t31)で UTF-8 のバイト単位の列番号、マクロ呼び出し、不明な座標を確認。V1 では最初のエラーの照合済みソースと、ソース表のあるカバレッジで、UTF-16 の該当位置への移動を確認。ソース表がなければ元の座標を表示 |
| T21 | 自動試験とリモート試験 | 同じファイルを持つ手元の2つのルートが、それぞれのサービスを使うこと（VS Code の試験）。下記の SSH の試験と [WSL2 の試験](docs/history.ja.md#windows-11wsl2t12t21t37t38u3)も通りました |
| T24 | 自動試験とキー操作 | ハイコントラスト、絞り込み後の件数、読み上げ用ラベルを検査。Xvfb 上でキー操作により cover-property と `tb.dut` で絞り込み、Formal で End と Enter を使って `cp_11` を開き、詳細の `NOT_REACHED` を確認 |

### V0 の完了判定と残作業

手元の例で[仕様書第7節](docs/spec.ja.md#7-実装順と完了条件)の閲覧に関する条件を満たしました。V0 の入力に RTL のソース表はありません。[WSL2 の T21](docs/history.ja.md#windows-11wsl2t12t21t37t38u3) は、ダイアログへの応答を自動化して通りました。メンテナーは2026年12月23日に、この結果をもって V0・V1 を受け入れ済みとしました。T09・T32 の未対応部分は上の表に残しています。

T21 の SSH 部分は macOS の VS Code 1.151.0 と Remote SSH 0.128.0 から Ubuntu 24.04.5 arm64 に接続して通りました。Linux 側の拡張機能ホストでは `remoteName=ssh-remote`、URI は `file` でした。両ホストの同じ絶対パスの下に `a/report.json` と `b/report.json` を用意しました。Mac では元のトップ `fsm` を保持し、Linux 側だけ `remote_a`、`remote_b` に変えました。別々のサービスが Linux 側のトップを読み、ルートをまたぐ比較を拒否しました。b の削除後はそのサービスだけが解放され、a では引き続き `cp_10` の詳細を取得できました。

- WSL2 の試験は x64 で、ダイアログへの応答を自動化して行いました。リモートのウィンドウでは Surfer の表示を拒否するため、統合試験のうち Surfer の2手順は省きました。
- [CI](.github/workflows/ci.yml) は VS Code の外で動く試験を実行します。上記のデスクトップ版の試験は手元で実行しました。
- アクティビティバーのアイコン `media/kirimasim.svg` は仮のもので、VSIX は作っていません。
- 読取サービスは要求を1件ずつ処理します。大容量ファイルの初回読込には数秒かかり、その間ほかの要求は待ちます。
- 比較の選択画面では、実行ごとに先頭5,000件までを表示し、上限を超えた場合は通知します。ツリーでは全件をページごとに閲覧できます。

## 境界と将来の作業

- 初期版では既存レポートの閲覧に集中します。サービス起動時にシミュレーション、フォーマル検証、UNR 解析を実行しません。
- V1 から実行、階層、bin・コードカバレッジ、回帰へ広げます。本体 P8 M1 の静的照会と P12 の行・分岐が使える版は、[参照した版](docs/interfaces.ja.md#1-参照した版) で確認してください。U0 の scan 用実行と波形・コード計測用実行を分けます。
- P13 は Surfer 連携、P14 は統合デバッグの提案です。このリポジトリの V0 と本体 P14 の M0 は別作業です。P14 にある設計 DB や Python サービスが既に存在するとは仮定しません。
- 非公開 RTL、ユーザーの絶対パス、認証情報、実案件のログや波形はテストデータに入れません。ライセンスは kirimasim と同じ `Apache-2.0 WITH LLVM-exception` です。依存を取り込む前に、このライセンスと両立するか確認します。開発用パッケージは [README](README.ja.md#ライセンス) に記載しています。拡張機能のパッケージ配布は別途検討します。
- 資料はすべて英語版（`X.md`）と日本語版（`X.ja.md`）を置き、英語版を正本とします。両方を同じコミットで直し、用語は[用語集](docs/glossary.ja.md)に合わせます。`tests/test_examples.py` は、入出力仕様の IPC-01 の通信例が両方の版で同じであることを検査します。
- この資料は `CLAUDE.md` を通じて、Claude Code のセッション開始時に毎回読み込まれます。現在の状態と残りの確認だけを書き、変更ごとの検証記録は[開発履歴](docs/history.ja.md)の末尾に追加します。
