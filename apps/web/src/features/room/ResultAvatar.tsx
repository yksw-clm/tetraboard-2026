import { useContext } from "react";
import type { PlayerAppearance } from "@tetraboard/protocol";
import { ResultAvatarSource } from "./gameResultPresentation";
import { PlayerAvatar } from "./PlayerAvatar";

export function ResultAvatar({
  playerId,
  appearance,
  className,
}: {
  playerId: string;
  appearance?: PlayerAppearance | null;
  className?: string;
}) {
  const scope = useContext(ResultAvatarSource);
  return (
    <PlayerAvatar
      appearance={appearance}
      frameTarget={scope && { ...scope, playerId }}
      className={className}
    />
  );
}
