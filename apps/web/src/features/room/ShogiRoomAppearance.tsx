import { useContext, type ReactNode } from "react";
import type { ShogiAppearanceId } from "@tetraboard/shogi-ui/presentation";
import { ShogiAppearanceProvider } from "@tetraboard/shogi-ui/board";
import { BoardAppearanceSettingsContext } from "../../shared/useBoardAppearanceSettings";
import { BoardAppearancePlaceholder } from "./BoardAppearancePlaceholder";

export function ShogiRoomAppearance({
  standard,
  children,
}: {
  standard?: boolean;
  children: ReactNode;
}) {
  const settings = useContext(BoardAppearanceSettingsContext);
  const selected = (settings?.selected ?? "classic") as ShogiAppearanceId;
  return (
    <ShogiAppearanceProvider
      selected={selected}
      standard={standard}
      prepared={settings?.shogiSprites}
      boardPlaceholder={settings?.pending ? <BoardAppearancePlaceholder /> : undefined}
    >
      {children}
    </ShogiAppearanceProvider>
  );
}
