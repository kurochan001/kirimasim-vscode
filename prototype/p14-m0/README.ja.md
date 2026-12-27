# P14 M0 の試作

[English](README.md)

SIR から作る回路図を計測するための試作です。計測する項目と理由は[承認済みの提案](https://github.com/kurochan001/kirimasim/blob/main/docs/notes/p14-m0-proposal.ja.md)にあります。ブランチ `p14-m0` に置いたままマージせず、拡張機能にも含めません。

| 部分 | 内容 |
|---|---|
| `exporter/` | `kirimasim --dump-sir=1` と `kirimasim inspect` を読み、モジュールごとにグラフを書き出します |
| `web/`、`extension.js` | elkjs でグラフを配置し、SVG で描く VS Code の画面です |
| `measure/` | 入力の準備、計測の実行、配置時間の集計をします。計測は VS Code（`run.js`）、ウィンドウを出さない Chrome（`chrome.js`）、Node.js（`node.js`）のいずれかで動かします |
| `tests/` | 小さな設計について手で書いたグラフとの照合と、同じ駆動元の線だけが合流する規則の試験です |

elkjs 0.12.2 は EPL-2.0 で利用します。npm から変更せずに導入し、ここには保存しません。

## テスト

```bash
npm ci --ignore-scripts
python3 -I tests/test_exporter.py
node --test tests/test_elkgraph.js
```

## 別のホストでの配置時間

Node.js 21 以降と Python 3.12 以降が必要です。kirimasim と RTL は要りません。`layout-jobs.json.br` は名前を除いたグラフで、elkjs に渡す大きさと配線は元のグラフと同じです。次のコマンドは 5 件に 1 件のグラフを選び、それぞれ最大 10 回配置します（遅いものは回数を減らします）。1 回の配置は 60 秒で打ち切ります。他の作業があると時間が使えなくなるため、計測中はマシンを空けておきます。

```bash
npm ci --ignore-scripts
node measure/node.js measure/layout-jobs.json.br wsl2.jsonl 10 5
python3 -I measure/times.py wsl2.jsonl
```

network simplex（`ns`）では、大きなグラフの一部が失敗します。原因はこの制限時間か、`Maximum call stack size exceeded` です。同じことは VS Code の中でも起きます。`times.py` は失敗の数を最後の行に出し、終了コード 1 で終わります。その数を報告に含め、そのまま進めてください。

集計の表、Node.js とシステムの版、CPU の型番を報告してください。結果の資料に元の数値も載せるので、`wsl2.jsonl` は残しておきます。

### WSL2 での結果（2026-12-27）

[results/wsl2.jsonl](results/wsl2.jsonl) に、438 個のグラフを 2 つの方式で配置した 876 件の結果がすべて入っています。集計の表の全体は `times.py` で出せます。時間の単位はミリ秒です。

| 入力 | 信号またはモジュール | 最大ノード数 | Brandes–Köpf：中央値 | 95 % | 最大 | network simplex：95 % | 失敗したグラフ |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Ibex のモジュール、代入の粒度 | 3 | 131 | 63.6 | 148 | 148 | 1,256 | 0 |
| Ibex のモジュール、演算子の粒度 | 4 | 143 | 70.1 | 151 | 151 | 888 | 0 |
| Ibex の 10 段のコーン、代入の粒度 | 38 | 683 | 1,339 | 2,532 | 3,318 | 52,686 | 20 |
| Ibex の 10 段のコーン、演算子の粒度 | 39 | 1,377 | 349 | 1,806 | 2,750 | 15,187 | 3 |
| すべて | 578 | 1,538 | 3.8 | 891 | 3,318 | 4,978 | 23 |

- **失敗**　失敗したのは network simplex だけです。22 個が 60 秒の制限時間に達し、1 個がコールスタックの上限を超えました。パーセンタイルには含めていません。
- **macOS との比較**　入力から名前を除いてあるので、大きさで 1 つに決まるグラフだけを、Apple M5 Max の Chrome で測った時間と比べました。Brandes–Köpf では、macOS で 5 ミリ秒以上かかった 170 個について、WSL2 の時間は中央値で 1.8 倍です。中央の 90 % は 1.35〜2.15 倍に収まります。network simplex でも中央値は 1.8 倍です。
- **ホスト**　AMD Ryzen 9 7950X（32 論理プロセッサー）、Windows 11、WSL2 の Ubuntu 24.04.4（カーネル 6.18.58.1）、Node.js 25.2.1、elkjs 0.12.2 です。
- **負荷**　WSL2 のほかのプログラムが使った CPU は、最大でも 0.3 コアでした。パソコン全体の負荷は、この計測を含めて中央値 9.5 %、最大 13.9 % です。このうち約 6 % は、計測の前から Windows 側のプログラムが使っていました。
- **順番**　グラフを 16 個に等間隔で分け、1 つずつ順に測りました。それぞれ別のプロセスで、通常の慣らしをしてから始めています。ファイルの中の順番は、1 回で測った場合と同じです。
