import type { DailyPuzzleResultInput } from "@tetraboard/protocol/daily-puzzles";
import { AppIcon } from "../../shared/ui/AppIcon";
import { dailyPuzzleResultLabels } from "./dailyPuzzleRecord";

export function DailyPuzzleResultIcon({ result }: { result: DailyPuzzleResultInput["result"] }) {
  const cleared = result === "cleared";
  return (
    <AppIcon
      name={cleared ? "check" : "flag"}
      className={cleared ? "size-4 text-brand-hover" : "size-4 text-muted"}
      role="img"
      aria-hidden={false}
      aria-label={dailyPuzzleResultLabels[result]}
    />
  );
}
