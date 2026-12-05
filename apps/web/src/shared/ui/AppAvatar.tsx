import { Avatar, cn } from "@heroui/react";
import { AppIcon } from "./AppIcon";
import { goldAvatarFrame } from "./avatarFrameStyle";
export function AppAvatar({
  src,
  className,
  label = "",
  frame,
}: {
  src: string | null;
  className?: string;
  label?: string;
  frame?: "gold";
}) {
  return (
    <Avatar
      data-avatar-frame={frame}
      className={cn(
        "size-9 shrink-0 rounded-full bg-surface-hover text-ink",
        className,
        frame === "gold" && goldAvatarFrame,
      )}
    >
      {src && <Avatar.Image src={src} alt={label} className="size-full object-cover" />}
      <Avatar.Fallback className="grid size-full place-items-center">
        <AppIcon name="user" />
      </Avatar.Fallback>
    </Avatar>
  );
}
