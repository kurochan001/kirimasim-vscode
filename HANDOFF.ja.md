# kirimasim-vscode 開発引き継ぎ

[English](HANDOFF.md) · [README](README.ja.md) · [リファレンス](docs/reference.ja.md) · [仕様書](docs/spec.ja.md) · [開発履歴](docs/history.ja.md) · [用語集](docs/glossary.ja.md) · [FAQ](docs/faq.ja.md) · 英語版が正本で、食い違ったときは英語版に従います。

## 現在の状況 · 2026年12月28日

**V0・V1・V2 は受け入れ済みです。再開地点は `main` です。** 根拠にした試験は [V2 の受け入れの記録](docs/history.ja.md#v2-の受け入れ)にあり、macOS と WSL2 で必要な再試験はありません。V2 では、波形を Surfer で開き、2回目以降の指定を[同じウィンドウ](docs/history.ja.md#surfer-のウィンドウとの連携t17t39)に送れます。[確認できた UNR の再生](docs/history.ja.md#unr-の再生から得るフォーマルのサンプルの時刻t16)からはフォーマルのサンプルの時刻が分かり、[シミュレーターが記録した波形のハッシュ](docs/history.ja.md#シミュレーターが記録した波形の照合v2)も照合に使います。[ソースからビルド](README.ja.md#ビルドと試験)してください。0.1.0 は、[macOS と WSL2 での確認](docs/history.ja.md#010-のパッケージ)のあと、[GitHub で VSIX として公開](https://github.com/kurochan001/kirimasim-vscode/releases/tag/v0.1.0)しました。

| `e305ac5` の確認項目 | 確認した範囲 |
|---|---|
| [読取サービスと拡張機能](docs/acceptance.ja.md#統合試験の結果) | 両環境で Python 3.12 と 3.14 を使い、各版で Python 334 件、TypeScript 106 件が合格 |
| [デスクトップと T21](docs/acceptance.ja.md#ワークスペースホストでの-t21) | 信頼済みの試験は macOS 79 件、WSL2 74 件。両環境で生成した UVM 案件の表示と制限モードも合格。WSL2 ではビューアの5手順を `skip` と記録し、別途 T21 に合格 |
| 実ツール | 両環境で kirimasim 0.7.1 による V1・U0 に合格。Surfer とフォーマル検証器があるのは macOS だけ。フォーマル検証器は、以前の統合版 `4f28c43` と、[2026年12月28日](docs/history.ja.md#現在の独自版検証器のレポートio-03t27)に kirimasim-formal-native `87a0a30` を使って合格。[`9a999e5`](docs/history.ja.md#独自版のレポートにあるクロックのない設計io-03) と [`e0c0b80`](docs/history.ja.md#読み取りの見直しio-03io-06ui-09) でも合格 |

**2026年12月28日の引き継ぎ**　最初の引き継ぎ時点で、`b702893` は macOS で Python 563 件、TypeScript 267 件とパッケージの検査に合格しました。デスクトップ試験も、VS Code 1.151.1 と 1.90.0、kirimasim 0.7.5 で、107 の手順すべてと制限モードに合格しています。その後の検査結果は[開発履歴](docs/history.ja.md#トランジスターの動作点の値s5)にあります。Ubuntu で最後に合格したのは `0045341` です。Claude Code 以外のコーディングエージェントは、[AGENTS.ja.md](AGENTS.ja.md) から読み始めてください。

| 引き継ぎの時点で残っていること | すること |
|---|---|
| CI | [`4bd8ad4`](https://github.com/kurochan001/kirimasim-vscode/actions/runs/52287178529) は両環境で合格した。[`9ff36cb`](https://github.com/kurochan001/kirimasim-vscode/actions/runs/52300444723) は手元の macOS と GitHub の Ubuntu で合格した。その後の実行と以前のワークフローの順番待ちは `gh run list` で確かめる |
| 0.1.0 の次のリリース | 保守者はまだ決めていない。追加した内容は [CHANGELOG.ja.md](CHANGELOG.ja.md) にある。0.1.0 には、`main` で修正済みの不具合が2つ残っている。[選んでいないファイルを読み込むこと](docs/history.ja.md#kirimasim-がパターンとして扱うソースのパスt09t12)と、[独自版検証器の正しいレポートを開けない場合があること](docs/history.ja.md#読み取りの見直しio-03io-06ui-09)。その前に WSL2 でデスクトップ試験を行うのがよい |
| WSL2 と Remote SSH | 0.1.0 より後に加えたものは、まだ試験していない。項目 3 を参照 |
| SPICE | コードはすべて `main` にある。S5 の残りと、その前提は項目 5 を参照。kirimaspice 側のことは[そのリポジトリの引き継ぎ](https://github.com/kurochan001/kirimaspice/blob/main/HANDOFF.md)にある |

## 次の作業

1. **V3 の最初の部分である P14 M1 は完了**　2026年12月26日に、WSL2 の代わりに Ubuntu で確認した結果で、保守者が受け入れました。[提案書](https://github.com/kurochan001/kirimasim/blob/main/docs/notes/p14-m1-proposal.ja.md)は 2026年12月24日に承認されました。手順1は、`inspect` にポートとインスタンスの位置を加えるもので、[`081b89723`](https://github.com/kurochan001/kirimasim/commit/081b89723522cd43ee29433fe58b6d82e68ce480) で kirimasim の `main` に入りました。手順2の `--schematic` は、2026年12月25日に [`138dbb2fa`](https://github.com/kurochan001/kirimasim/commit/138dbb2fac58c2066e3db9e6a9ae463952d52f7d) で続きました。[回路図の画面](README.ja.md#回路図を表示するv3)（手順3）はこのリポジトリの `main` にあります。このオプションを持つ最初の公開版は、kirimasim 0.7.4 です。形式が変わったら [schematic.json](docs/example/schematic.json) を作り直し、`scripts/check-v1.py` を `--check-schematic` 付きで実行します。手順4の[確認](docs/acceptance.ja.md#モジュール単位の回路図p14-m1)は、macOS と [Ubuntu](docs/history.ja.md#wsl2-の代わりに-ubuntu-で確認した回路図再実行カバレッジの表示v3run-01run-03t14) で合格しました。[WSL2](docs/history.ja.md#wsl2-で確認した回路図再実行カバレッジの表示v3run-01run-03t14) でも合格しました。手作業の確認は、スクリプトで操作して行いました。[0.7.4 の Linux 用の配布物](docs/history.ja.md#wsl2-で確認した-kirimasim-074-の-linux-用の配布物v3)でも、もう一度合格しています。P14 M2 には別の提案が必要で、P13 M2 の後に進めます。V3 の残りと V4 は[それぞれの前提](docs/spec.ja.md#7-実装順と完了条件)を待ちます。
2. **kirimasim 0.7.2**　設定 2・3 は、波形の[ハッシュをシミュレーターに求める](docs/history.ja.md#設定-23-でシミュレーターにハッシュを求めるv2)ようになりました。0.7.1 はこのオプションをエラーにするため、その版で試すときはユーザー設定の `kirimasim.waveformDigest` をオフにします。macOS では 0.7.2、0.7.4、[0.7.5](docs/history.ja.md#kirimasim-075-と-bin-の名前t14)、Ubuntu では `519e542a7` のビルドと [0.7.5 の Linux 用の配布物](docs/history.ja.md#ubuntu-で確認した-spice-の回路図と-kirimasim-075s2s7av3)で合格しました。WSL2 では、`2646d6dec` のビルドと 0.7.4 で [`check-v1.py --check-digest`](docs/history.ja.md#wsl2-で確認した-kirimasim-074-の-linux-用の配布物v3) に合格しています。この設定のデスクトップ試験の項目には Surfer が必要です。0.7.5 より新しい `463ff9f63` のビルドは、macOS で [V1 と U0 の検査](docs/history.ja.md#kirimasim-がパターンとして扱うソースのパスt09t12)に合格しました。
3. **未確認の項目**　手元のフォルダーを開いたウィンドウで **DUT 仕様書（Word）** を押し、システムのアプリケーションで開く操作。[Word で仕様書が開くことと、Remote SSH での V2](docs/history.ja.md#word-の仕様書と-windows-11-からの-remote-sshv2v3u3) は、2026年12月27日に確認しました。[0.1.0 のパッケージ](docs/history.ja.md#010-のパッケージ)では、ブラウザーでのダウンロード、Windows 標準のファイル選択ダイアログ、別のパソコンの SSH 接続先が未確認です。WSL2 では、kirimasim 0.7.5 の Linux 版アーカイブと、0.1.0 より後の追加分を含むデスクトップ試験が未確認です。実物の x86-64 の Linux 機では、kirimasim 0.7.5 のアーカイブが未確認です。
4. **保存した回帰テスト**　[issue 7](docs/history.ja.md#試行の測定値とフォーマル検査io-06)、[issue 3](docs/history.ja.md#uvm-テンプレートの回帰テストio-06u9)、[issue 5](docs/history.ja.md#失敗のグループ比較二分探索io-06)、[issue 4](docs/history.ja.md#試行のログ結果波形ソースio-06) は実装済みです。`0802ed4` で、Surfer を使う手順を除いて [WSL2 でも合格](docs/history.ja.md#回帰テストの画面と回路図の-wsl2-での試験)しました。[issue 6](docs/history.ja.md#失敗した試行の再実行run-01run-03io-06)（失敗した試行の再実行）は macOS、Ubuntu、[WSL2](docs/history.ja.md#wsl2-で確認した回路図再実行カバレッジの表示v3run-01run-03t14) で合格し、5件の issue はすべて閉じました。ビューからの[計画の実行](docs/history.ja.md#回帰テストビューからの計画の実行run-01run-03io-06)は、macOS と Ubuntu で合格しました。`dv.py` による [UVM プロジェクトの回帰テスト](docs/history.ja.md#拡張機能からの-uvm-プロジェクトの回帰テストu8run-01run-03)（U8）も同じです。どちらも WSL2 は未確認で、[この手順](docs/acceptance.ja.md#回帰テストの試行t15t36)で確認します。UVM テンプレートの波形も、`364f9b1` 以降のテンプレートを使い [macOS で確認](docs/history.ja.md#uvm-テンプレートの回帰テストの波形と数値io-06)しました。
5. **SPICE 対応は S1〜S4、S7 と、S5 の大部分を実装済み**　S5 で残っているのは、収束しなかったノードの印です。　[計画](docs/spice.ja.md)は、kirimaspice を使う段階 S0〜S7 からなり、2026年12月27日に保守者が決めた[順番](docs/spice.ja.md#段階)で進めます。S2 は[ネットリストの回路を図で表示](README.ja.md#spice-のネットリストを図で表示するs2)します。必要なコマンド `inspect`（K1）は、kirimaspice 0.0.4 から使えます。このリリースに実行ファイルはないため、タグからビルドします。[確認](docs/history.ja.md#spice-のネットリストの回路図s2)は、VS Code 1.151.1 と 1.90.0 で実物の kirimaspice を使い、macOS と [Ubuntu](docs/history.ja.md#ubuntu-で確認した-spice-の回路図と-kirimasim-075s2s7av3) で合格しました。WSL2 と Remote SSH での確認が残っていて、[手順](docs/acceptance.ja.md#spice-のネットリストの回路図s2)があります。形式を変えた後は、`scripts/check-spice.py` を `--write` 付きで実行してください。[S7a](README.ja.md#記号を動かすs7a) では記号を動かせます。[確認](docs/history.ja.md#spice-の回路図の記号の移動s7a)には、同じ2つの環境で合格しました。[S7b](README.ja.md#ネットリストを編集するs7b) では、回路図からネットリストを編集できます。必要な K7 は、kirimaspice の `main` に [`1e692a9`](https://github.com/kurochan001/kirimaspice/commit/1e692a9) で入りました。リリースにはまだ含まれていません。[確認](docs/history.ja.md#回路図からのネットリストの編集s7b)に合格し、VS Code の中での手順も [macOS と Ubuntu](docs/history.ja.md#macos-と-ubuntu-の-vs-code-で確認したネットリストの編集s7b) で合格しました。[S1](README.ja.md#spice-のネットリストを実行するs1) では、ネットリストを実行し、回路図とつながった波形を見られます。[確認](docs/history.ja.md#spice-のネットリストの実行と波形s1)と、[VS Code の中での手順](docs/history.ja.md#macos-と-ubuntu-の-vs-code-で確認した-spice-の波形s1)に、macOS と Ubuntu で合格しました。WSL2 と Remote SSH での確認が残っていて、[手順](docs/acceptance.ja.md#spice-のネットリストの実行と波形s1)があります。[実行の結果の値](README.ja.md#回路図に値を表示するs5)も回路図に表示できます。[確認](docs/history.ja.md#実行の結果の値の回路図への表示s5)の記録があります。[S3](README.ja.md#実行を一時停止し途中の波形を見るs3) では、実行を一時停止し、途中の波形を見られます。[S4](README.ja.md#実行中に設定を変えるs4) では、実行中に設定を変えられます。必要な K2〜K4 は、kirimaspice の `main` に [`8bd87fa`](https://github.com/kurochan001/kirimaspice/commit/8bd87fa) までで入りました。リリースにはまだ含まれていません。どちらも macOS での確認に合格しました（[S3](docs/history.ja.md#spice-の実行の一時停止と途中の波形s3)、[S4](docs/history.ja.md#spice-の実行中の設定変更s4)）。手作業の手順は、どちらも残っています。[測定結果の表](docs/history.ja.md#spice-の実行の測定結果と記録していない電流s5)と、記録のない電流を記録し直すボタンは、K5 と K6 を使います。kirimaspice の `main` に [`b8125f5`](https://github.com/kurochan001/kirimaspice/commit/b8125f5) までで入りました。どちらも macOS の VS Code 1.151.1 での確認に合格しました。手作業の手順と、VS Code 1.90、Linux、WSL2、Remote SSH での確認が残っています。**T50 には、実装前に提案と保守者の承認が必要です。**
   - **トランジスターの動作点の値（S5）は実装済みです。** **値の表示** を有効にし、記号を選んで未記録の項目を押すと、確認のうえ K6 で再実行できます。[手作業の手順](docs/acceptance.ja.md)と[検査結果](docs/history.ja.md#トランジスターの動作点の値s5)を参照してください。
   - **収束しなかったノードの印（T50）**　kirimaspice は [`1c54b60`](https://github.com/kurochan001/kirimaspice/commit/1c54b60) からノードの名前を出しますが、警告の文の中だけです。先に、`--result` か制御のプロトコルに項目を足す提案が kirimaspice 側で必要です。最初の警告は、後の補助で動作点が求まったときにも出ます。印を付けるのは、実行が失敗したときだけにしてください。

   どの段階も、[必要な承認](docs/spice.ja.md#承認事項)が出るまで着手しないでください。S0 の試作は、マージしないブランチ `spice-s0` にあります。

**保存の処理は Linux でも試験してください。** [拡張機能](src/extension.ts)の `editorChanged` を変えたときは、WSL2 か Ubuntu でもデスクトップ試験を実行します。ハードリンク経由の保存を無視してしまう欠陥は、[macOS の試験では見つかりません](docs/history.ja.md#v2-の機能の-wsl2-での試験)。

**ファイル通知だけでは、結果を変更ありにしません。** 先に[読み取りサービスが内容を比べます](docs/history.ja.md#通知だけでは変更ありにしないrun-05t32)。監視するファイルを増やすときは、読み取りサービスの入力か、[記録の処理](service/kirimasim_reader/records.py)の `shown_file` にも加えてください。加えないと、そのファイルの通知が届くたびに変更ありになります。

**T16 は完了し、制限は残します。** サンプルに時刻を付けてよいのは[再生の検査](service/kirimasim_reader/replay.py)だけです。単独のフォーマル結果には付けません。読取サービスは、[行・分岐・トグルの点を含むもの](docs/history.ja.md#unr-計画の行分岐トグルio-04ui-09)も含めて、保存済みの `analyze` の出力を開きますが、`analyze` は起動しません。拡張機能のスキャンは、これまでどおりコードカバレッジ付きの実行を断ります。`UNREACHABLE` の点とレビュー候補は、V4 で条件と根拠を表示できるようになるまで拒否します。[同梱の出力](README.ja.md#保存した-unr-の解析を確認するv2)で試せます。

**T17・T39 は、拡張機能が独自に持つ WCP クライアントで完了しました。** P13 の M2 にある `kirimasim.viewer` クライアントは未着手です。利用できるようになったら、置き換える前に[現在のクライアント](service/kirimasim_reader/wcp.py)と比べてください。[連携中のウィンドウの規則](docs/interfaces.ja.md#surfer-での表示)は維持します。対象は1つのフォルダーと1つのファイルだけで、別の読込の後は使わず、ユーザーの Surfer の設定は変更しません。デスクトップ試験とは別に、実物の Surfer で[ビューアの試験](docs/acceptance.ja.md#surfer-でのローカル波形の表示t16t17t39)を実施します。完全に隠れた、または最小化した Surfer は[応答しない](docs/history.ja.md#隠れた-surfer-のウィンドウと-linux-での-surfert17map-04)ため、この試験ではどのウィンドウも一部が見えるようにします。

## V1 と kirimasim 0.7.1

[シミュレーション設定の 4 番目](README.ja.md#式とfsmのカバレッジ)で行・分岐・式・FSM を計測します。5 番目は[トグル](README.ja.md#トグルカバレッジ)も加えます。U0 には 1 番、VCD・FST には 2・3 番を使います。[保存済みの例](docs/example/control-coverage.json)はオフラインで開けます。拡張機能から実行した結果の **ソースへ移動** は、カバレッジのソース表と選択した入力、ハッシュを照合します。設定変更時は[読取処理](service/kirimasim_reader/measurements.py)、[記録の検査](service/kirimasim_reader/records.py)、[試験](docs/acceptance.ja.md#071-の式と-fsm-のカバレッジ)を一緒に確認してください。

[設計ビュー](README.ja.md#保存した設計階層を表示するv1)は `parentPath` と `valueHex` を保持します。0.7.1 の実行ファイルを `KIRIMASIM` に設定し、`python3 -I -B scripts/check-v1.py "$KIRIMASIM" --check-extended --check-timing --check-toggle --check-stop` を実行してください。階層や文字列の表示を変更したら[バイト列の例](docs/example/byte-demo.json)も確認します。[旧版の例](docs/example/design.json)では親情報のないファイルを引き続き試せます。

**RTL への移動**　初めて開くときに、選択した全ソースのハッシュを記録と照合します。選択したソースに `` `line `` があれば、コメント内でも定義・最初のエラー・カバレッジのどこからも開きません。[インクルードされたファイルも](docs/history.ja.md#インクルードされたファイルの-line-指示子t09)、現在の内容を調べます。名前をマクロで指定したものと、フォルダーの外のファイルはたどりません。[最初の試験記録](docs/history.ja.md#最初のエラーと定義での-line-指示子t09)も参照してください。

## New UVM Project

独立した [UVM 計画と操作手順](docs/uvm.ja.md)に、U0 の契約受け入れ、U2 のプロジェクトビュー、U3 の結合試験をまとめました。V0〜V4 と UNR の計画は維持します。U1 と契約の正本は[テンプレート側](https://github.com/kurochan001/kirimasim-uvm-template)です。信頼できるローカルの Git クローンを使用してください。[最初の契約試験](docs/history.ja.md#new-uvm-projectu0u2u3)では `c2036e2`、[操作例の撮影](docs/history.ja.md#uvm-プロジェクトの操作例)では `78a6571` を使いました。

実装は[画面制御](src/projects.ts)、[専用サービス](service/kirimasim_reader/uvm.py)、[応答検査](service/kirimasim_reader/uvm_contract.py)を参照してください。拡張機能の起動時にテンプレートのコードは実行しません。2回の承認と `--expect-plan-id` を維持してください。[試験データ](test/fixtures/uvm/NOTICE)のスキーマと例はリビジョンを固定しています。更新時は連携先の互換性規則と照合します。

[U3](docs/uvm.ja.md#uvm-連携計画) では macOS と WSL2 でテンプレート `78a6571` を使用しました。新しい `63202a3` も [macOS](docs/history.ja.md#新しい-uvm-テンプレートでのデスクトップ試験) と [WSL2](docs/history.ja.md#新しい-uvm-テンプレートでの-wsl2-の試験) で合格しました。統合前には [Ubuntu ローカル](docs/history.ja.md#複数ルートの-uvm-案件t21t35)と [Remote SSH](docs/history.ja.md#remote-ssh-での-kirimasim-071-と-uvm-テンプレート) でも確認しました。[生成した仕様書は Word で開けます](docs/history.ja.md#word-の仕様書と-windows-11-からの-remote-sshv2v3u3)。WSL2 にあるファイルは、保護ビューで開きます。[U8](docs/uvm.ja.md#u8-拡張機能からの回帰テスト) では、プロジェクトの回帰テストを実行できます。U4〜U7 と U9 は今後の作業です。

## 再開時の動作確認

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
| フォーマルのサンプルと再生（T16） | [保存済みの解析](docs/example/analyze/manifest.json)を開きます。`state_10` には再生のサンプル2が 25 ns と表示され、`state_11` は INCONCLUSIVE のままです。別のフォーマル結果の `cp_10` はサンプル2とだけ表示します。[手順](docs/acceptance.ja.md#フォーマルのサンプルと再生t16)を参照してください。 | [再生の検査](service/kirimasim_reader/replay.py)・[UNR](service/kirimasim_reader/unr.py)・[ビューア](src/waveform.ts) |
| 回帰結果（T15・T36） | [保存済みの例](docs/example/regression)を開くと、`wrap` の seed 23 は初回が既知の失敗、診断再実行が成功です。[波形のある例](docs/example/attempt/nightly)では、失敗した試行の **ソースへ移動** で `fifo_tb.sv` の19行目が開きます。[計画の実行](docs/acceptance.ja.md#回帰テストの試行t15t36)と失敗した試行の再実行では、kirimasim-regress を起動します。 | [読取](service/kirimasim_reader/regression.py)・[表示](src/views.ts) |

### CI と結合試験

macOS からプッシュする前に、[ローカル検査](README.ja.md#ビルドと試験)で送信するコミットの `./check.sh` を Node.js 24、Python 3.12 と 3.14 で実行します。フックはクローンごとに設定します。追加の作業ツリーやフックのない環境では、最後のリベース後に `./scripts/check-macos.sh HEAD` を実行してください。

[GitHub Actions](.github/workflows/ci.yml) はプッシュとフォークからのプルリクエストで、同じ検査を Ubuntu 24.04 で実行します。リリース前には `gh workflow run ci.yml --ref main` で macOS 26 の検査も実行し、公開するコミットで両方が合格したことを確かめます。VS Code 内の試験は別に行います。

[統合試験の結果](docs/acceptance.ja.md#統合試験の結果)に試験済みの組み合わせがあります。実ツールでのデスクトップ試験は `KIRIMASIM_TEST_SIMULATOR` に信頼できる kirimasim 0.7.1、0.7.2、0.7.4、0.7.5 のいずれかの実行ファイルの絶対パス、`KIRIMASIM_UVM_TEMPLATE` に信頼できるローカルのテンプレートクローンを指定して `npm run test:vscode` を実行します。[U3](docs/acceptance.ja.md#uvm-プロジェクト連携)と [U0 の互換性](docs/history.ja.md#kirimasim-071-での-u0-スキャンt38)も参照してください。

## 進捗

- [`service/`](service) に Python の読取、実行、ビューア、UVM 用のサービスがあります。読取サービスは [IPC-01](docs/interfaces.ja.md#v0-の通信例) を実装し、シミュレーターなしで保存済みの結果を開きます。
- [`src/`](src) は プロジェクト、Runs、Formal、Coverage / UNR、設計、回帰テスト、比較 と[回路図の画面](src/schematic.ts)を提供します。回路図のページは [`media/schematic/`](media/schematic) にあります。制限モードでは Python も外部ツールも起動しません。

| 選択 | 理由 |
|---|---|
| VS Code `^1.90.0` | `@types/vscode` 1.90 でコンパイルしており、使う API はすべてそれより古い版からあります。ワークスペースの信頼（1.57）、`vscode.l10n`（1.73）、Tree View、テキスト文書の内容提供、ファイル監視です。下限は Ubuntu 24.04 で確認しました |
| Python 3.12 以降 | 仕様が Python 3.12 を挙げており、UNR のデータを書いた kirimasim-unr もこの版で動きます。サービスは標準ライブラリだけを使います。古い Python では `service/main.py` が1行の説明と終了値3で止まり、拡張機能は `UNAVAILABLE` と表示します。3.12.14 と 3.14.7 で試しました |
| 実行時の npm パッケージは1つ | 回路図のノードの配置に [elkjs](README.ja.md#ライセンス) 0.12.2 を使います。版を固定し、変更せずに、[ページ](media/schematic/page.js)のワーカーの中だけで元のファイルから読み込みます。ほかはすべて開発用です。`@vscode/test-electron` は取り込まず、`npm run test:vscode` はインストール済みの VS Code を起動します |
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
| T08 | 自動化済み | `test_reader_unr`、`test_reader_ipc`、`test_reader_mutations`、VS Code の試験 |
| T10 | 自動化済み | `test_reader_ipc`（501件）、`client.test`（A → B → A） |
| T11、T33、T34 | 自動化済み | `test_reader_ipc`、`client.test` |
| T22 | 自動化済み | 制限モードでの VS Code の試験 |
| T23 | 自動化済み | `test_reader_ipc`（参照とコマンド URI）、`client.test`（Python がない、または古い）、`compare.test`（コマンドリンクの形のラベルも通知ではテキストのまま） |
| T31 | 自動化済み | `compare.test`、VS Code の試験 |
| T09 | 一部 | ファイル番号だけでは RTL を開きません。[V1 の定義の試験](docs/acceptance.ja.md#解析した設計の定義を開くui-04t09t32)で同名ファイルと変更後の RTL を確認しました。[カバレッジ](docs/acceptance.ja.md#カバレッジから-rtl-を開くt09t18t32)からは、ソース表に名前がある照合済みの入力だけを開きます。選択したソースか、そこからインクルードしたファイルに `` `line `` があれば RTL を開きません。インクルードされたファイルは記録にないため、実行後に変わったもの、フォルダーの外のもの、名前をマクロで指定したものの中の指示子は見落とすことがあります |
| T32 | 一部 | 変更・削除・未保存の入力、glob の文字を含む名前、外部へのリンクで証拠を表示しないこと。詳細のタブは、表示するたびと、入力に未保存の編集が付いたり消えたりしたときに読み直し、再接続の後に別の項目を表示しないこと（`test_reader_ipc`、VS Code の試験）。V1 では変更時に定義、エラー、カバレッジのプレビューを無効にし、該当する診断を消します。値を表示する装飾は未実装です |
| T35 | 自動・対話試験 | 読取中のルート削除と仮想ルート（VS Code の試験）。秘密に見える引数を画面で伏せること。標準エラーの原文、例外の本文、未知の応答 ID を診断ログに残さないこと（`compare.test`、`client.test`、`test_reader_ipc`）。信頼付与は上記の対話試験で確認 |
| T18 | 自動化済み | [位置の試験](docs/acceptance.ja.md#ソース座標t14t18t31)で UTF-8 のバイト単位の列番号、マクロ呼び出し、不明な座標を確認。V1 では最初のエラーの照合済みソースと、ソース表のあるカバレッジで、UTF-16 の該当位置への移動を確認。ソース表がなければ元の座標を表示 |
| T21 | 自動試験とリモート試験 | [WSL2](docs/history.ja.md#統合後の-wsl2-での試験) と [Remote SSH](docs/history.ja.md#remote-ssh-での-kirimasim-071-と-uvm-テンプレート) でルートを分離し、片方を削除しても残りの読取サービスを使えることを確認 |
| T24 | 自動試験とキー操作 | ハイコントラスト、絞り込み後の件数、読み上げ用ラベルを検査。Xvfb 上でキー操作により cover-property と `tb.dut` で絞り込み、Formal で End と Enter を使って `cp_11` を開き、詳細の `NOT_REACHED` を確認 |

### 制限事項

- T09・T32 には上表の制限が残っています。[受け入れ判定](docs/acceptance.ja.md#3-総合判定)も参照してください。
- アクティビティバーのアイコン `media/kirimasim.svg` は仮のものです。Marketplace での公開には、PNG のアイコンも必要です。
- 読取サービスは要求を1件ずつ処理します。大容量ファイルの初回読込には数秒（[55 MB で約2秒](docs/history.ja.md#大きなファイルの読み込みの高速化io-01)）かかり、その間ほかの要求は待ちます。
- 比較の選択画面では、実行ごとに先頭5,000件までを表示し、上限を超えた場合は通知します。ツリーでは全件をページごとに閲覧できます。
- macOS では、検査が終わっても試験用の VS Code の本体が数分残ることがあります。負荷の高いときに多く起きます。ランナーは拡張機能ホストの終了から20秒後に本体を止め、そのことを表示して、レポートで合否を決めます。拡張機能ホストが終わらないウィンドウは、これまでどおり失敗です。
- Linux の VS Code 1.90 は、ワークスペースフォルダーを取り除いたときに[ファイルの監視を失う](docs/history.ja.md#読み取りの見直しio-03io-06ui-09)ことがあり、ウィンドウを再読み込みするまで変更を通知しません。デスクトップ試験の手順がこのために失敗すると、ランナーは `REPEATED` と表示し、試験を1回だけやり直します。
- 開いたときに読めなかったログやカバレッジファイルには、比べる基準がありません。内容が同じでも、通知が届けば結果は変更ありになります。**結果を開き直す** で解消します。

## 境界と将来の作業

- サービス起動時にシミュレーション、検証器、スキャンを実行しません。U0 用の実行と波形・コード計測用の実行を分けます。保存した回帰結果は読み取り専用で、再実行の結果は `runs/` の下の新しい回帰テストになります。ジョブは別のセッションで動くため、猶予が終わる前に `kirimasim-regress` を強制終了しないでください。
- P13 は Surfer 連携、P14 は統合デバッグの計画です。このリポジトリの V0〜V4 と P14 の M0〜M5 は別の番号です。P14 はこのリポジトリの Python サービスを広げ、2 つ目は作りません。P14 にある設計 DB が既に存在するとは仮定しません。
- 非公開 RTL、ユーザーの絶対パス、認証情報、実案件のログや波形はテストデータに入れません。ライセンスは kirimasim と同じ `Apache-2.0 WITH LLVM-exception` です。依存を取り込む前に、このライセンスと両立するか確認します。開発用パッケージは [README](README.ja.md#ライセンス) に記載しています。VSIX は、追加のパッケージを使わずに [package.py](scripts/package.py) で作ります。公式の道具 `vsce` の一部が独自のライセンスだからです。Marketplace での公開は別途検討します。
- 資料はすべて英語版（`X.md`）と日本語版（`X.ja.md`）を置き、英語版を正本とします。両方を同じコミットで直し、用語は[用語集](docs/glossary.ja.md)に合わせます。コマンド、設定、計測設定、メッセージを変えたら、[リファレンス](docs/reference.ja.md)と[困ったときは](docs/troubleshooting.ja.md)も更新します。`tests/test_examples.py` は、入出力仕様の IPC-01 の通信例が両方の版で同じであることを検査します。
- この資料は `CLAUDE.md` を通じて、Claude Code のセッション開始時に毎回読み込まれます。現在の状態と残りの確認だけを書き、変更ごとの検証記録は[開発履歴](docs/history.ja.md)の末尾に追加します。
