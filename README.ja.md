# senritsu

[English](README.md)

senritsu は、GitHub Actions のジョブで、どのステップが runner の CPU・メモリ・ネットワーク・ディスクを使っているかを見せるアクションである。
ステップとリソースを1本の時間軸にそろえて並べるので、遅いステップが CPU・ネットワーク・ディスクのどれを待っているのかを見分けやすい。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/report-dark.png">
  <img alt="レポートの画面。上に Go のビルドのステップが並び、その下に CPU・メモリ・ネットワーク・ディスク・ディスク容量・待ち時間のグラフが同じ時間軸で並ぶ。ビルドの間、CPU は100%近くで推移し、CPU 待ちが起きている。" src="docs/report-light.png">
</picture>

> [!NOTE]
> senritsu はまだ初期の段階で、レポートの形や入力はバージョンによって変わることがある。

## 使い方

ジョブの先頭に1ステップ足す。

```yaml
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: ma-chisuke/senritsu@v0.6.0
      # 以降は普段のステップ
```

プライベートリポジトリでは、ステップの時刻を読む権限もジョブに要る。

```yaml
    permissions:
      contents: read
      actions: read
```

権限がないときもグラフは出るが、ステップごとには区切られない。

senritsu はまだバージョン 1 になっていない。それまでは、0.5 から 0.6 のように真ん中の数字が上がるリリースで、JSON の形式や判定が変わることがある。何が変わったかはリリースノートに書く。

## 出力

ジョブが終わると、次の3つが実行結果に加わる。

- **job summary の表**：ステップごとの時間と、CPU・メモリ・ネットワーク・ディスクの使用量と、何が足を引っ張ったか。表の上には、ディスクの使用率が最も高かったときの値と、そのときの空きを示す。空きがディスクの5%か1 GB を下回ると警告を出す。
- **HTML のレポート**：job summary のリンクから、展開せずにブラウザで開ける。グラフにマウスを乗せると値が出る。ステップを選ぶか、グラフの上をドラッグすると、その範囲を拡大する。CPU のグラフの上端は runner のすべてのコア、メモリのグラフの上端は runner のすべてのメモリなので、線の高さがそのまま使用率になる。

- **数値の JSON**：スクリプトや AI エージェント向け。ステップごとの合計と Limited by の値、すべてのサンプルを含む。単位はフィールド名に入っていて（`cpuPercent`、`diskWrittenBytes` など）、わかりにくいフィールドは `definitions` で説明している。

表の **Limited by** は、ステップの時間の半分以上を占めた原因を示す。

| 値 | 意味 |
|---|---|
| CPU | すべてのコアが埋まっていた |
| One core | 使われていたのは1コアほどで、コアを増やしても速くならない見込みが高い |
| Some cores | 1コアより多く使っていたが、すべてのコアは使っていなかった。コアを増やしても速くならない見込みが高い |
| Disk | ディスクを待っていた |
| Memory | メモリをほぼ使い切っていたか、メモリが空くのを待っていた |
| Network? | ネットワークだけが忙しかった。Linux はネットワーク待ちを測らないので、推定である |
| Runner idle | sleep していたか、遅いサーバーなど runner の外を待っていた |
| Mixed | 半分以上を占める原因がなかった |
| – | 短すぎて判定できない（およそ3秒未満） |

レポートと JSON は実行の artifact で、GitHub CLI でも取得できる。

```sh
gh api repos/OWNER/REPO/actions/runs/RUN_ID/artifacts --jq '.artifacts[] | select(.name | endswith(".json")) | .id'
gh api repos/OWNER/REPO/actions/artifacts/ARTIFACT_ID/zip > senritsu.json   # パスは zip だが圧縮されていない
```

レポートは、使っているリポジトリの artifact として保存される。senritsu がほかのサービスにデータを送ることはない。

## 入力

| 名前 | 既定 | 内容 |
|---|---|---|
| `interval-seconds` | `1` | 計測の間隔（秒） |
| `retention-days` | リポジトリの設定 | HTML のレポートを残す日数 |
| `token` | `github.token` | ステップの時刻を読むトークン |

## 制約

- 対応するのは Linux の runner だけである。ほかの runner では警告を出し、何も記録しない。
- GitHub が返すステップの時刻は秒単位なので、ステップの境目は最大1秒ほどずれる。1秒未満のステップはほとんど測れず、その使用量は隣のステップに入る。
- 待ち時間は、runner がいる最上位の cgroup（`/system.slice` など）について測る。Docker が起動したコンテナは含まれ、カーネル自身のスレッドは含まれない。カーネルのスレッドは、ステップが書いたファイルをあとからディスクに書き出す。コンテナの中で動くジョブ（`container:`）では、そのコンテナについて測る。こうした cgroup を読めない環境では待ち時間はマシン全体の値になり、この遅れた書き出しのせいで、何もしていないステップが Disk と判定されることがある。
- メモリは runner 全体について測る。ステップが起動したコンテナのメモリ上限（`docker run --memory` など）は見えない。そのコンテナの中でメモリが足りなくなったステップは、Runner idle と判定されることがある。
- ディスク容量は、ワークスペースがあるディスクについて測る。使われている領域の大半は、ツールや SDK など runner のイメージに最初から入っているもので、GitHub の runner では 40〜60 GB ある。そのため、レポートでは使用量ではなく使用率を示す。
- バックグラウンドのステップや並列のグループで同時に動くステップは、タイムライン上でそれぞれ別の行に描く。使用量はステップごとに分けられないので、そうしたステップの数値は runner 全体の値になる。表ではそうしたステップに印を付け、JSON では `ranWithSteps` に一緒に動いたステップを示す。
- メモリ不足などで runner ごと落ちると、レポートは残らない。

senritsu に問題が起きても、警告を出すだけでジョブは失敗しない。

ステップの実行中に senritsu がするのは、`/proc` を1秒に1回、CPU の優先度を最低にして読むことだけである。demo のジョブでは、CPU 時間は1秒あたり約1ミリ秒、メモリは約 50 MB だった。それ以外の処理はすべて最後のステップのあとに行い、ジョブが数秒延びる。記録に使った量は JSON の `overhead` にある。

## 開発

```sh
npm ci
npm test
npm run build   # dist/ を作る。dist/ もコミットする
```

## ライセンス

[MIT](LICENSE)。同梱しているパッケージは [dist/THIRD_PARTY_LICENSES.txt](dist/THIRD_PARTY_LICENSES.txt) に挙げている。
