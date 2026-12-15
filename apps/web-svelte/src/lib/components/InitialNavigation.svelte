<script lang="ts">
  import type { GameId } from "@tetraboard/protocol/games";
  import { gameDefinition } from "../games.ts";
  import mark from "../assets/brand/tetraboard-mark.svg?no-inline";
  import BrandLogo from "./BrandLogo.svelte";
  import Icon from "./ui/Icon.svelte";

  let { game, current = false }: { game: GameId; current?: boolean } = $props();
  const lobby = $derived(gameDefinition(game));
</script>

<svelte:head>
  <link rel="preload" as="image" href={mark} />
  <link rel="preload" as="image" href={lobby.src} />
</svelte:head>

<header class="border-0 border-b border-solid border-line bg-[#f9fbfac9]">
  <div
    class="mx-auto max-w-[1148px] px-6 [@media(max-width:650px)]:px-5 [@media(max-width:374px)]:px-4 flex flex-wrap items-center gap-x-5"
  >
    <div class="min-h-[68px] [@media(max-width:767px)]:min-h-[60px] flex items-center">
      <a
        href="/"
        aria-label="TetraBoard"
        class="inline-flex shrink-0 items-center gap-3 no-underline [@media(max-width:1023px)]:gap-2"
      >
        <BrandLogo />
      </a>
    </div>
    <nav aria-label="メインナビゲーション" class="flex items-center gap-5 text-sm font-bold">
      <a href="/" class="inline-flex min-h-11 items-center gap-2 text-brand no-underline">
        <Icon name="home" />ホーム
      </a>
      <a href="/posts" class="inline-flex min-h-11 items-center gap-2 text-muted no-underline">
        <Icon name="chat" />掲示板
      </a>
      <a
        aria-current={current ? "page" : undefined}
        href={lobby.href}
        class="inline-flex min-h-11 items-center gap-2 text-brand no-underline"
      >
        <span class="grid size-6 place-items-center">
          <img
            src={lobby.src}
            width={lobby.width}
            height={lobby.height}
            alt=""
            aria-hidden="true"
            decoding="async"
            draggable="false"
            class={[
              "block h-auto w-5 max-h-6 object-contain",
              lobby.style === "reversi" && "rounded-lg",
            ]}
          />
        </span>
        {lobby.name}
      </a>
    </nav>
  </div>
</header>
