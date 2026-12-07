import { fourShogiPracticePath } from "@tetraboard/protocol/games";
import { AppButtonLink } from "../../shared/ui/AppButton";
import { practiceTopEntrySearch } from "../practice/practiceEntry";

export function LocalCpuMatchLink() {
  return (
    <div className="flex flex-col items-start gap-1.5">
      <AppButtonLink
        to={`${fourShogiPracticePath}${practiceTopEntrySearch}`}
        appearance="primary"
        className="min-h-12 [@media(max-width:767px)]:w-full"
        aria-describedby="local-cpu-match-note"
      >
        今すぐCPUと1局
      </AppButtonLink>
      <p id="local-cpu-match-note" className="m-0 text-xs text-muted">
        四人将棋・登録不要・記録に残りません
      </p>
    </div>
  );
}
