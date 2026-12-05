import { useContext, type ReactNode } from "react";
import type { ShogiAppearanceId } from "@tetraboard/shogi-ui/presentation";
import { ShogiAppearanceProvider } from "@tetraboard/shogi-ui/board";
import { BoardAppearanceDisplayContext } from "../../shared/useBoardAppearanceSettings";
import { BoardAppearancePlaceholder } from "./BoardAppearancePlaceholder";

export function ShogiRoomAppearance({
  standard,
  children,
}: {
  standard?: boolean;
  children: ReactNode;
}) {
  const appearance = useContext(BoardAppearanceDisplayContext);
  const selected = (appearance?.selected ?? "classic") as ShogiAppearanceId;
  return (
    <ShogiAppearanceProvider
      selected={selected}
      standard={standard}
      prepared={appearance?.shogiSprites}
      boardPlaceholder={appearance?.pending ? <BoardAppearancePlaceholder /> : undefined}
    >
      {children}
    </ShogiAppearanceProvider>
  );
}
