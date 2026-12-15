<script lang="ts">
  import { legalAcknowledgement } from "@tetraboard/protocol/legal-consent";
  import {
    loginProviderNames,
    xLoginEnabled,
    providersWithX,
    standardProviders,
  } from "#lib/client/socialProviders.ts";
  import type { socialSignIn } from "#lib/client/socialSignIn.svelte.ts";
  import googleIcon from "../assets/auth/google.png";
  import discordIcon from "../assets/auth/discord.svg";
  import xIcon from "../assets/auth/x.svg";
  import Button from "./ui/Button.svelte";
  import PrivacyLinks from "./PrivacyLinks.svelte";
  let {
    signIn,
    responsive = false,
  }: { signIn: ReturnType<typeof socialSignIn>; responsive?: boolean } = $props();
  const id = $props.id();
</script>

<div class="@container w-full flex flex-col gap-3">
  <div
    class={["grid grid-cols-1 gap-2", responsive && !xLoginEnabled() && "@min-[480px]:grid-cols-2"]}
  >
    {#each xLoginEnabled() ? providersWithX : standardProviders as provider}
      <Button
        appearance="secondary"
        class={`min-h-11! w-full gap-2.5! border-[#747775]! bg-white px-3! text-sm! font-medium! text-[#1f1f1f]! ${provider === "google" ? "[font-family:Google_Sans,Arial,sans-serif]" : ""}`}
        describedBy={id}
        disabled={!!signIn.pending}
        pending={signIn.pending === provider}
        onclick={() => signIn.start(provider)}
      >
        {#if provider === "google"}<span class="relative size-5 shrink-0 overflow-hidden">
            <img
              draggable={false}
              aria-hidden="true"
              src={googleIcon}
              alt=""
              width="40"
              height="40"
              class="absolute -left-2.5 -top-2.5 size-10 max-w-none"
            />
          </span>
        {:else}<img
            draggable={false}
            aria-hidden="true"
            src={provider === "twitter" ? xIcon : discordIcon}
            alt=""
            width="20"
            height={provider === "twitter" ? 20 : 15}
            class={provider === "twitter" ? "size-5 shrink-0" : "h-[15px] w-5 shrink-0"}
          />{/if}
        {loginProviderNames[provider]}で続ける
      </Button>
    {/each}
  </div>
  <p {id} class="text-xs leading-relaxed text-muted">{legalAcknowledgement}</p>
  <PrivacyLinks newTab />
</div>
