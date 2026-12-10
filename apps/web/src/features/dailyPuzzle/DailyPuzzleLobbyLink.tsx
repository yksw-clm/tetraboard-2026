import { dailyPuzzleGameIds } from "@tetraboard/daily-puzzle/schedule";
import type { GameId } from "@tetraboard/protocol/games";
import { AppButtonLink } from "../../shared/ui/AppButton";
import { AppIcon } from "../../shared/ui/AppIcon";
import { useTodayPuzzle } from "./useTodayPuzzle";

export default function DailyPuzzleLobbyLink({ game }: { game: GameId }) {
  const supported = dailyPuzzleGameIds.some((id) => id === game);
  const today = useTodayPuzzle(supported);
  if (!supported || !today) return null;
  return (
    <AppButtonLink
      to={`/daily?game=${game}`}
      appearance="quiet"
      className="px-[9px] text-[13px] [@media(max-width:767px)]:min-h-11 [@media(max-width:767px)]:px-1.5"
    >
      <AppIcon name="board" />
      今日のパズル
    </AppButtonLink>
  );
}
