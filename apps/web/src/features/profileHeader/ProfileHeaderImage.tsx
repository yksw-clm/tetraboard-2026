import { useState } from "react";
import { profileHeaderHeight, profileHeaderWidth } from "@tetraboard/protocol/profile-header";

const frameClassName = "aspect-[4/1] w-full rounded-lg";

export function ProfileHeaderImage({
  src,
  preview = false,
  reserve = false,
  onLoad,
  onError,
}: {
  src?: string;
  preview?: boolean;
  reserve?: boolean;
  onLoad?: (src: string) => void;
  onError?: (src: string) => void;
}) {
  const [failed, setFailed] = useState<string>();
  if (!src)
    return reserve ? <div className={`${frameClassName} bg-surface-muted`} aria-hidden /> : null;
  if (src === failed) return null;
  return (
    <img
      className={`${frameClassName} h-auto object-cover`}
      src={src}
      width={profileHeaderWidth}
      height={profileHeaderHeight}
      alt={preview ? "ヘッダー画像のプレビュー" : "プロフィールのヘッダー画像"}
      onLoad={onLoad && (() => onLoad(src))}
      onError={() => {
        setFailed(src);
        onError?.(src);
      }}
      draggable={false}
    />
  );
}
