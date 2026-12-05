import { Avatar, cn } from "@heroui/react";
import type { AvatarFrameTarget } from "@tetraboard/protocol";
import { usePublicAvatarFrame } from "../avatarFrames";
import { AppIcon } from "./AppIcon";
import { goldAvatarFrame } from "./avatarFrameStyle";
export function AppAvatar({
  src,
  className,
  label = "",
  frame,
  frameTarget,
  frameRevision,
}: {
  src: string | null;
  className?: string;
  label?: string;
  frame?: "gold";
  frameTarget?: AvatarFrameTarget;
  frameRevision?: string;
}) {
  const currentFrame = usePublicAvatarFrame(frameTarget, frameRevision) ?? frame;
  return (
    <Avatar
      data-avatar-frame={currentFrame}
      className={cn(
        "size-9 shrink-0 rounded-full bg-surface-hover text-ink",
        className,
        currentFrame === "gold" && goldAvatarFrame,
      )}
    >
      {src && <Avatar.Image src={src} alt={label} className="size-full object-cover" />}
      <Avatar.Fallback className="grid size-full place-items-center">
        <AppIcon name="user" />
      </Avatar.Fallback>
    </Avatar>
  );
}
