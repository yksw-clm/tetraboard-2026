import type { boardPreviewSets } from "./boardPreviewSets";
import { SupporterBoardPreview } from "./SupporterBoardPreview";

const descriptions = {
  "shogi-futamoji": "黄土色の盤に、王将や歩兵と書かれた黄色い駒",
  "shogi-dark": "白い罫線の墨色の盤に、白字の黒い駒",
  "reversi-walnut": "茶色の木目の盤に、縁に溝のある黒石と白石",
  "reversi-slate": "青灰色の盤に、明るい縁取りの平たい黒石と白石",
  "gomoku-celadon": "淡い緑の盤に、つやのない黒石と乳白色の石",
  "gomoku-indigo": "濃紺の盤に、明るい縁とつやのある黒石と白石",
};

export default function SupporterBoardPreviews({ groups }: { groups: typeof boardPreviewSets }) {
  return (
    <div className="grid gap-4 pt-2 text-sm">
      {groups.map(({ game, sets }) => (
        <div key={game} className="space-y-1.5">
          <h4 className="font-semibold">{game}</h4>
          <div className="grid grid-cols-[repeat(2,minmax(0,8rem))] gap-3 text-center leading-tight">
            {sets.map((preview) => (
              <SupporterBoardPreview key={preview.id} {...preview} alt={descriptions[preview.id]} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
