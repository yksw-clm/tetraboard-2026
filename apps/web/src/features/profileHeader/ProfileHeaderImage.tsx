import { useState } from "react";
import { profileHeaderHeight, profileHeaderWidth } from "@tetraboard/protocol/profile-header";

export function ProfileHeaderImage({ src, preview = false }: { src?: string; preview?: boolean }) {
  const [failed, setFailed] = useState<string>();
  if (!src || src === failed) return null;
  return (
    <img
      className="aspect-[4/1] h-auto w-full rounded-lg object-cover"
      src={src}
      width={profileHeaderWidth}
      height={profileHeaderHeight}
      alt={preview ? "ヘッダー画像のプレビュー" : "プロフィールのヘッダー画像"}
      onError={() => setFailed(src)}
      draggable={false}
    />
  );
}
