import type { ReactNode } from "react";
import type { ShogiAppearanceId } from "@tetraboard/shogi-ui/presentation";
import { ShogiAppearanceProvider } from "@tetraboard/shogi-ui/board";
import { useBoardAppearanceSelection } from "../../shared/useBoardAppearanceSettings";

export function ShogiRoomAppearance({
  standard,
  children,
}: {
  standard?: boolean;
  children: ReactNode;
}) {
  const selected = useBoardAppearanceSelection() as ShogiAppearanceId;
  return (
    <ShogiAppearanceProvider selected={selected} standard={standard}>
      {children}
    </ShogiAppearanceProvider>
  );
}
