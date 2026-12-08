import { preloadRecovery } from "../../shared/preloadRecovery";
import { AppButton } from "../../shared/ui/AppButton";

export function PracticeBoardNotice({
  session,
}: {
  session: {
    cpuFailure: "retry" | "reload" | null;
    finishing: boolean;
    retryCpu: () => void;
  };
}) {
  const { cpuFailure, finishing } = session;
  if (!cpuFailure && !finishing) return null;
  return (
    <div className="max-w-xs rounded-xl bg-surface p-2 text-center text-xs shadow-md">
      {cpuFailure === "reload" ? (
        <div className="flex flex-col items-center gap-2" role="alert">
          CPUを読み込めませんでした。アプリが更新された可能性があります。
          <AppButton
            size="compact"
            className="pointer-events-auto"
            onPress={() => preloadRecovery.reload()}
          >
            再読み込み
          </AppButton>
        </div>
      ) : cpuFailure ? (
        <div className="flex flex-col items-center gap-2" role="alert">
          CPUが着手できませんでした。
          <AppButton size="compact" className="pointer-events-auto" onPress={session.retryCpu}>
            再試行
          </AppButton>
        </div>
      ) : finishing ? (
        <p role="status">残りの対局を進めています…</p>
      ) : null}
    </div>
  );
}
