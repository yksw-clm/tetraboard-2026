# 将棋の盤と駒の素材

配布元は [Shogi Images](https://sunfish-shogi.github.io/shogi-images/) です。[配布元リポジトリ](https://github.com/sunfish-shogi/shogi-images)のライセンスは CC0 1.0 Universal です。

- 二文字（`futamoji`）は、2026年12月5日（JST）に [futamoji.zip](https://sunfish-shogi.github.io/shogi-images/futamoji.zip) から取得した PNG を無加工で収録しています。盤の面と線は配布元の `board/resin_458x500.svg` の色を CSS で再現しています。
- ダーク（`dark`）は、同日に [hitomoji_dark.zip](https://sunfish-shogi.github.io/shogi-images/hitomoji_dark.zip) から取得した PNG を無加工で収録しています。盤の面と線は配布元の `board/dark_458x500.svg` の色を CSS で再現しています。
- 各セットの `black_blank.png` と `white_blank.png` は四人将棋の裏王に使います。素材の取得時に、各セットの `piece.svg` の文字レイヤー（`id="layer1"`）を隠して Chrome で1120×592に描画し、先手の王の枠（x=0、y=0）と後手の王の枠（x=0、y=296）を Canvas で140×148に切り出しました。収録時に加工はしていません。
- 標準（`classic`）の駒は Shogi Images の一文字駒（木目、`hitomoji_wood`）とバイト単位で一致します。`*_dead_king2.png` と `board-wood.webp` の出典は未確認です。
