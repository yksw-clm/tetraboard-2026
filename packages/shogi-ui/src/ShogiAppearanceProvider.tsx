import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { ShogiAppearanceId } from "./shogiAppearance";
import {
  classicSprites,
  loadShogiSprites,
  prepareShogiSprites,
  type ShogiSprites,
} from "./shogiPieceImages";

type ExtraAppearanceId = Exclude<ShogiAppearanceId, "classic">;

type Appearance = {
  id: ShogiAppearanceId;
  sprites: ShogiSprites;
  onPieceError?: () => void;
  boardPlaceholder?: ReactNode;
};
const classic: Appearance = { id: "classic", sprites: classicSprites };
const ShogiAppearanceContext = createContext(classic);

export function useShogiAppearance() {
  return useContext(ShogiAppearanceContext);
}

export function ShogiAppearanceProvider({
  selected,
  standard = false,
  prepared,
  boardPlaceholder,
  children,
}: {
  selected: ShogiAppearanceId;
  standard?: boolean;
  prepared?: ShogiSprites;
  boardPlaceholder?: ReactNode;
  children: ReactNode;
}) {
  const [ready, setReady] = useState<{
    id: ExtraAppearanceId;
    standard: boolean;
    sprites: ShogiSprites;
  }>();
  const [failed, setFailed] = useState<Partial<Record<ExtraAppearanceId, true>>>({});
  const requested = selected !== "classic" && !failed[selected] ? selected : null;
  useEffect(() => {
    if (!requested || prepared) return;
    let current = true;
    const fail = () => setFailed((previous) => ({ ...previous, [requested]: true }));
    void (async () => {
      try {
        const sprites = await loadShogiSprites(requested);
        if (!current) return;
        const prepared = await prepareShogiSprites(sprites, standard);
        if (!current) return;
        if (prepared) setReady({ id: requested, standard, sprites });
        else fail();
      } catch {
        if (current) fail();
      }
    })();
    return () => {
      current = false;
    };
  }, [requested, standard, prepared]);

  const sprites =
    prepared ??
    (ready?.id === requested && ready?.standard === standard ? ready.sprites : undefined);

  const appearance =
    requested && sprites
      ? {
          id: requested,
          sprites,
          onPieceError: () => setFailed((previous) => ({ ...previous, [requested]: true })),
        }
      : classic;
  return (
    <ShogiAppearanceContext.Provider value={{ ...appearance, boardPlaceholder }}>
      {children}
    </ShogiAppearanceContext.Provider>
  );
}
