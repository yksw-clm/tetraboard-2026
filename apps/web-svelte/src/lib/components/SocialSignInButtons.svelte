<script lang="ts">
  import { legalAcknowledgement } from "@tetraboard/protocol/legal-consent";
  import {
    loginProviderNames,
    loginProviders,
    type SocialProvider,
  } from "#lib/client/socialProviders.ts";
  import type { socialSignIn } from "#lib/client/socialSignIn.svelte.ts";
  import SocialProviderButton from "./SocialProviderButton.svelte";
  import PrivacyLinks from "./PrivacyLinks.svelte";
  let {
    signIn,
    responsive = false,
    adminOnly = false,
    consentAbove = false,
    busy = false,
    onSignIn,
  }: {
    signIn: ReturnType<typeof socialSignIn>;
    responsive?: boolean;
    adminOnly?: boolean;
    consentAbove?: boolean;
    busy?: boolean;
    onSignIn?: (provider: SocialProvider) => void;
  } = $props();
  const providers: readonly SocialProvider[] = $derived(adminOnly ? ["google"] : $loginProviders);
  const id = $props.id();
</script>

<div class="@container w-full flex flex-col gap-3">
  {#if consentAbove && !adminOnly}<p class="text-xs leading-relaxed text-muted">
      {legalAcknowledgement}
    </p>{/if}
  <div
    class={[
      "grid grid-cols-1 gap-2",
      responsive && providers.length === 2 && "@min-[480px]:grid-cols-2",
    ]}
  >
    {#each providers as provider}
      <SocialProviderButton
        {provider}
        describedBy={adminOnly || consentAbove ? undefined : id}
        disabled={busy || !!signIn.pending}
        pending={signIn.pending === provider}
        onclick={() => (onSignIn ?? signIn.start)(provider)}
      >
        {loginProviderNames[provider]}で続ける
      </SocialProviderButton>
    {/each}
  </div>
  {#if !adminOnly}{#if !consentAbove}<p {id} class="text-xs leading-relaxed text-muted">
        {legalAcknowledgement}
      </p>
    {/if}<PrivacyLinks newTab />{/if}
</div>
