<script lang="ts">
  import type { BoardAuthor } from "@tetraboard/protocol/board";
  import { followWithState } from "../../client/linkState.ts";
  import { gameCatalog, type GameId } from "@tetraboard/protocol/games";
  import Avatar from "../ui/Avatar.svelte";
  let { author, game }: { author: BoardAuthor; game: GameId } = $props();
  const target = $derived(author.profileTarget);
  let frame = $state<"gold">();
  $effect(() => {
    const profile = target;
    frame = undefined;
    if (!profile) return;
    let active = true;
    let stop: (() => void) | undefined;
    void import("../players/avatarFrames.ts").then(({ watchAvatarFrame, frameTarget }) => {
      const key = frameTarget(profile);
      if (key && active) stop = watchAvatarFrame(key, (value) => (frame = value));
    });
    return () => {
      active = false;
      stop?.();
    };
  });
  const query = $derived("?game=" + game + (gameCatalog[game].hasModes ? "&mode=singles" : ""));
</script>

{#snippet content()}
  <Avatar src={author.avatarUrl} {frame} /><span class="min-w-0 font-semibold wrap-anywhere">
    {author.name}
  </span>
{/snippet}
{#if target?.source === "profile"}
  {@const path =
    (author.username
      ? "/users/@" + encodeURIComponent(author.username)
      : "/players/" + target.profileId) + query}
  <a
    href={path}
    onclick={(event) => followWithState(event, path, { profileBackSteps: 1 })}
    class="flex min-w-0 max-w-full items-center gap-2 relative z-10 rounded-control text-ink no-underline hover:underline underline-offset-2 focus-visible:outline-3 focus-visible:outline-focus focus-visible:outline-offset-2"
  >
    {@render content()}
  </a>
{:else}<span class="flex min-w-0 max-w-full items-center gap-2">{@render content()}</span>{/if}
