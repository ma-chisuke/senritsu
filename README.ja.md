# senritsu

[English](README.md)

senritsu は、GitHub Actions のジョブで、どのステップが runner の CPU・メモリ・ネットワーク・ディスクを使っているかを見せるアクションである。
ステップとリソースを1本の時間軸にそろえて並べるので、遅いステップが CPU・ネットワーク・ディスクのどれを待っているのかを見分けやすい。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/report-dark.png">
  <img alt="レポートの画面。上に Go のビルドのステップが並び、その下に CPU・メモリ・ネットワーク・ディスク・待ち時間のグラフが同じ時間軸で並ぶ。ビルドの間、CPU は100%近くで推移し、CPU 待ちが起きている。" src="docs/report-light.png">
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
      - uses: ma-chisuke/senritsu@v0.1.0
      # 以降は普段のステップ
```

プライベートリポジトリでは、ステップの時刻を読む権限もジョブに要る。

```yaml
    permissions:
      contents: read
      actions: read
```

権限がないときもグラフは出るが、ステップごとには区切られない。

## 出力

ジョブが終わると、次の2つが実行結果に加わる。

- **job summary の表**：ステップごとの時間と、CPU・メモリ・ネットワーク・ディスクの使用量と、何が足を引っ張ったか。
- **HTML のレポート**：job summary のリンクから、展開せずにブラウザで開ける。グラフにマウスを乗せると値が出る。ステップを選ぶか、グラフの上をドラッグすると、その範囲を拡大する。

表の **Limited by** は、ステップの時間の半分以上を占めた原因を示す。

| 値 | 意味 |
|---|---|
| CPU | すべてのコアが埋まっていた |
| One core | 使われていたのは1コアほどで、コアを増やしても速くならない見込みが高い |
| Disk | ディスクを待っていた |
| Memory | メモリが空くのを待っていた |
| Network? | ネットワークだけが忙しかった。Linux はネットワーク待ちを測らないので、推定である |
| Runner idle | sleep していたか、遅いサーバーなど runner の外を待っていた |
| Mixed | 半分以上を占める原因がなかった |
| – | 短すぎて判定できない（およそ3秒未満） |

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
- 同時に動くステップはレポートの上で重なり、使用量をステップごとに分けられない。
- メモリ不足などで runner ごと落ちると、レポートは残らない。

senritsu に問題が起きても、警告を出すだけでジョブは失敗しない。

## 開発

```sh
npm ci
npm test
npm run build   # dist/ を作る。dist/ もコミットする
```

## ライセンス

[MIT](LICENSE)。同梱しているパッケージは [dist/THIRD_PARTY_LICENSES.txt](dist/THIRD_PARTY_LICENSES.txt) に挙げている。
