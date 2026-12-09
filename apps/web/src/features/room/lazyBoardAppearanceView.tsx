import { lazy, type ComponentType } from "react";
import type { GameId } from "@tetraboard/protocol/games";
import { boardAppearanceFamily } from "../../shared/boardAppearanceFamily";

export function lazyBoardAppearanceView<Props extends object>(
  game: GameId,
  load: () => Promise<{ default: ComponentType<Props> }>,
  pageFor: (props: Props) => string,
) {
  return lazy(async () => {
    if (!boardAppearanceFamily(game)) return load();
    const [{ default: View }, { BoardAppearanceProvider }] = await Promise.all([
      load(),
      import("../../shared/BoardAppearanceProvider"),
    ]);
    return {
      default: function ViewWithAppearance(props: Props) {
        return (
          <BoardAppearanceProvider game={game} page={pageFor(props)}>
            <View {...props} />
          </BoardAppearanceProvider>
        );
      },
    };
  });
}
