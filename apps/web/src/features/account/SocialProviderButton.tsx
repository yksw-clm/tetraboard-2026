import type { ComponentProps, ReactNode } from "react";
import { AppButton } from "../../shared/ui/AppButton";
import type { SocialProvider } from "./useSocialSignIn";

type SocialProviderButtonProps = Omit<
  ComponentProps<typeof AppButton>,
  "appearance" | "size" | "className" | "children"
> & {
  provider: SocialProvider;
  children: string;
};

const buttonClasses =
  "min-h-11 w-full gap-2.5 border-[#747775] bg-white px-3 text-sm font-medium text-[#1f1f1f]";
const providerClasses = {
  google: `${buttonClasses} [font-family:Google_Sans,Arial,sans-serif]`,
  discord: buttonClasses,
} satisfies Record<SocialProvider, string>;

const providerIcons = {
  google: (
    <span aria-hidden="true" className="relative size-5 shrink-0 overflow-hidden">
      <img
        src="/assets/auth/google.png"
        alt=""
        draggable={false}
        width={40}
        height={40}
        className="absolute -left-2.5 -top-2.5 size-10 max-w-none"
      />
    </span>
  ),
  discord: (
    <img
      src="/assets/auth/discord.svg"
      alt=""
      aria-hidden="true"
      draggable={false}
      width={20}
      height={15}
      className="h-[15px] w-5 shrink-0"
    />
  ),
} satisfies Record<SocialProvider, ReactNode>;

// 状態を持たない包みなので、初回 JS を増やすメモ化をしない。
export function SocialProviderButton({ provider, children, ...props }: SocialProviderButtonProps) {
  "use no memo";

  return (
    <AppButton {...props} appearance="secondary" className={providerClasses[provider]}>
      {providerIcons[provider]}
      {children}
    </AppButton>
  );
}
