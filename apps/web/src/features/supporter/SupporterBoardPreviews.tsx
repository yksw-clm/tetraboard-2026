// 対局で描画した盤から、駒・石が並ぶ部分を切り出した画像を使います。
const boardPreviews = [
  {
    game: "将棋",
    sets: [
      { id: "shogi-futamoji", name: "二文字" },
      { id: "shogi-dark", name: "ダーク" },
    ],
  },
  {
    game: "リバーシ",
    sets: [
      { id: "reversi-walnut", name: "ウォールナット" },
      { id: "reversi-slate", name: "スレート" },
    ],
  },
  {
    game: "五目並べ",
    sets: [
      { id: "gomoku-celadon", name: "青磁" },
      { id: "gomoku-indigo", name: "夜藍" },
    ],
  },
] as const;

function BoardPreview({ id, name }: { id: string; name: string }) {
  return (
    <figure className="m-0 grid min-w-0 grid-cols-1 content-start gap-1">
      <img
        src={`/assets/supporter/${id}.webp`}
        alt=""
        width={256}
        height={256}
        loading="lazy"
        decoding="async"
        className="block aspect-square h-auto w-full min-w-0 rounded-md"
      />
      <figcaption className="wrap-anywhere">{name}</figcaption>
    </figure>
  );
}

export function SupporterBoardPreviews({ compact = false }: { compact?: boolean }) {
  return compact ? (
    <div className="grid max-w-72 grid-cols-3 gap-2 text-center text-[11px] leading-tight min-[390px]:text-xs lg:col-start-2 lg:row-span-3 lg:row-start-1 lg:max-w-none lg:self-center">
      {boardPreviews.map(({ game, sets: [preview] }) => (
        <div key={game} className="grid min-w-0 content-start gap-1">
          <p className="font-semibold">{game}</p>
          <BoardPreview {...preview} />
        </div>
      ))}
    </div>
  ) : (
    <div className="grid gap-4 pt-2 text-sm">
      {boardPreviews.map(({ game, sets }) => (
        <div key={game} className="space-y-1.5">
          <h4 className="font-semibold">{game}</h4>
          <div className="grid grid-cols-[repeat(2,minmax(0,8rem))] gap-3 text-center leading-tight">
            {sets.map((preview) => (
              <BoardPreview key={preview.id} {...preview} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
