<script lang="ts">
  import { page } from "$app/state";
  import { session } from "../client/session.svelte.ts";
  import { siteNavigation, login } from "../navigation.ts";
  import { beginLogin } from "../client/account.ts";
  import type { GameId } from "@tetraboard/protocol/games";
  import Icon from "./ui/Icon.svelte";
  import Avatar from "./ui/Avatar.svelte";
  let {
    mobile = false,
    last,
    frame,
  }: { mobile?: boolean; last: GameId; frame?: "gold" } = $props();
  const links = $derived(siteNavigation(page.url.pathname, last, session.current, mobile));
  const user = $derived(session.current.status === "signed-in" ? session.current.user : null);
</script>

{#if links.length}
  <nav
    data-sveltekit-reload
    aria-label={mobile ? "下部ナビゲーション" : "メインナビゲーション"}
    class={mobile
      ? "app-theme fixed inset-x-0 bottom-0 z-20 grid grid-cols-4 gap-1 border-t border-solid border-line bg-white px-2 pt-1 pb-[calc(4px+env(safe-area-inset-bottom))] [@media(min-width:768px)]:hidden"
      : "flex self-stretch items-center gap-1 [@media(max-width:767px)]:hidden"}
  >
    {#each links as link}
      <a
        href={link.href}
        aria-current={link.active ? "page" : undefined}
        onclick={() => {
          if (link.href === login) beginLogin("mobile-navigation", last);
        }}
        class={[
          "flex shrink-0 items-center justify-center font-bold no-underline",
          mobile
            ? "min-h-14 min-w-0 flex-col gap-1 rounded-xl px-1 py-1 text-[11px]"
            : "gap-2 text-sm min-h-[56px] border-b-2 border-solid px-3 [@media(max-width:1023px)]:gap-1 [@media(max-width:1023px)]:px-2 [@media(max-width:1023px)]:text-xs",
          link.active
            ? mobile
              ? "bg-surface-hover text-brand"
              : "border-brand text-brand"
            : mobile
              ? "text-muted hover:bg-surface-hover"
              : "border-transparent text-muted hover:text-brand",
        ]}
      >
        {#if link.icon === "game"}
          <span class="grid size-6 place-items-center">
            <img
              aria-hidden="true"
              src={link.game.src}
              width={link.game.width}
              height={link.game.height}
              alt=""
              decoding="async"
              draggable="false"
              class={[
                "block h-auto w-5 max-h-6 object-contain pointer-events-none select-none",
                link.game.style === "reversi"
                  ? "rounded-lg"
                  : link.game.style === "gomoku"
                    ? "rounded-md"
                    : "",
              ]}
            />
          </span>
        {:else if link.icon === "user"}
          {#if user?.avatarUrl || (user && !user.isGuest)}<Avatar
              src={user.avatarUrl}
              {frame}
              class="size-6 [&_svg]:size-4"
            />{:else}<span class="grid size-6 place-items-center rounded-full bg-surface-hover">
              <Icon name="user" class="size-4" />
            </span>{/if}
        {:else}<Icon name={link.icon} />{/if}
        <span>{link.label}</span>
      </a>
    {/each}
  </nav>
{/if}
