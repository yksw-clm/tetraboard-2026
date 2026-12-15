import { Link } from "react-router";
import { howToPlayPath } from "@tetraboard/protocol/how-to-play-metadata";

export function LobbyGameListHeading() {
  return (
    <div className="mb-1 flex flex-wrap items-center gap-x-4">
      <h2 id="game-list-title" className="text-xl font-bold">
        ゲーム一覧
      </h2>
      <Link
        to={howToPlayPath}
        state={{ scrollToTop: true }}
        className="inline-flex min-h-11 items-center rounded-control text-sm font-semibold text-brand underline focus-visible:outline-[3px] focus-visible:outline-focus"
      >
        遊び方ガイド
      </Link>
    </div>
  );
}
