# SPICE S0 の試作

[English](README.md)

[kirimaspice](https://github.com/kurochan001/kirimaspice) の回路図と実行中の波形を描き、かかる時間を測る試作です。目的は[計画](https://github.com/kurochan001/kirimasim-vscode/blob/main/docs/spice.ja.md)に、結論は[結果の記録](https://github.com/kurochan001/kirimasim-vscode/blob/main/docs/spice-s0.ja.md)にあります。ブランチ `spice-s0` に置いたままマージせず、拡張機能には含めません。

| 部分 | 内容 |
|---|---|
| `exporter/` | K1 の代わり。kirimaspice のパーサを使い、ネットリストの回路を JSON に書き出す |
| `netlists/` | この試作のために書いた回路。リング発振器とメモリアレイは `repeat.py` が書き出す |
| `web/` | 画面側。`sheet.js`・`layout.js`・`arrange.js` が回路を配置し、`check.js` が図を読み戻し、`svg.js` が描く。`waves.js` は波形を描く |
| `live/` | `sim.py` は `libkirimaspice_c` を動かし、K2 と K3 の代わりをする。`service.py` は命令を中継し、波形を間引く |
| `measure/` | Node.js と、ウィンドウのない Chrome での測定。`circuits.jsonl.br` は書き出したネットリスト87本、`summary.py` は表の出力 |
| `results/` | 記録の元になった測定値 |
| `tests/` | 配置、読み戻し、波形、一時停止の規則 |

elkjs 0.12.2 を EPL-2.0 で使っています。npm から変更せずに入れ、ここには置いていません。

## テスト

```bash
npm ci --ignore-scripts
node --test tests/*.js
python3 tests/test_live.py <kirimaspice> <libkirimaspice_c> <kirimaspice checkout>/examples
```

最後の1行には、共有ライブラリを含む kirimaspice のビルドが必要です。`tests/test_exporter.py` は、書き出した結果を、同じネットリストを別の簡単な方法で読んだ結果と比べます。

## 測定

測定中は、そのマシンでほかの作業をしないでください。Chrome が通常の場所にないときは `CHROME_BINARY` で指定します。

```bash
node measure/layout.js measure/circuits.jsonl.br results/layout-node.jsonl 5
node measure/schematics.js measure/circuits.jsonl.br results/layout-chrome.jsonl 10
node measure/live.js <libkirimaspice_c> results/live.jsonl 100
node measure/paint.js > results/paint.json
python3 measure/waves.py <raw file> > results/file.json
python3 measure/summary.py
```

所要時間は、最初の測定が約6分、2番目と3番目がそれぞれ3分弱でした。raw ファイルには、`netlists/live_rlc.sp` を `.tran 10n 40m` にして実行した400万点の結果を使いました。`layout.js` の4番目の引数にフォルダを渡すと、図も書き出します。

## 別のネットリストを書き出す

書き出しのプログラムは kirimaspice の内部ヘッダを使うため、`8fab150` のチェックアウトとそのビルドが必要です。`INC` と `LIBS` は、そのビルドのインクルードパスとライブラリです。

```bash
g++ -std=c++23 -O1 -I<checkout>/src/parser $INC -DSPDLOG_FMT_EXTERNAL -fopenmp exporter/circuit.cpp $LIBS -o circuit
./circuit a.sp b.sp > circuits.jsonl
```

`.IF` は受け付けません。`.INCLUDE` より後の行番号は、kirimaspice のメッセージと同じく、取り込んだ行も数えた番号になります。
