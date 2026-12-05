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
    const [view, appearance] = await Promise.all([
      load(),
      import("../../shared/BoardAppearanceProvider").catch(() => null),
    ]);
    if (!appearance) return view;
    const { default: View } = view;
    const { BoardAppearanceProvider } = appearance;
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
