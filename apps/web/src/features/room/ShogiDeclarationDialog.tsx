import { AppButton } from "../../shared/ui/AppButton";
import { AppDialog } from "../../shared/ui/AppDialog";

export function ShogiDeclarationDialog({
  canPlay,
  onClose,
  onDeclare,
}: {
  canPlay: boolean;
  onClose: () => void;
  onDeclare: () => void;
}) {
  return (
    <AppDialog size="compact" title="入玉を宣言しますか？" theme="shogi" onClose={onClose}>
      <p>
        敵陣に玉と玉以外の駒10枚以上があり、王手がかかっていないことが条件です。敵陣の駒と持ち駒の合計が31点以上なら勝利、24〜30点なら引き分けです。条件を満たさない宣言は敗北になります。
      </p>
      <div className="mt-4 flex justify-end gap-2">
        <AppButton size="compact" appearance="secondary" onPress={onClose}>
          キャンセル
        </AppButton>
        <AppButton size="compact" isDisabled={!canPlay} onPress={onDeclare}>
          宣言する
        </AppButton>
      </div>
    </AppDialog>
  );
}
