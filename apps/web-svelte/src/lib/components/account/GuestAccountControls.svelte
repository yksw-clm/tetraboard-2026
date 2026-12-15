<script lang="ts">
  import { loginProviders } from "../../client/socialProviders.ts";
  import { socialSignIn } from "../../client/socialSignIn.svelte.ts";
  import SocialSignInButtons from "../SocialSignInButtons.svelte";
  const signIn = socialSignIn("guest-account", null, () => null);
</script>

<div class="flex flex-col gap-3">
  <p class="text-sm text-muted">
    ゲストの名前と記録はこのブラウザで使えます。Cookieを削除すると復旧できません。Google{$loginProviders.includes(
      "twitter",
    )
      ? "・X"
      : ""}・Discordに連携すると別端末でも使えます。
  </p>
  <SocialSignInButtons {signIn} responsive consentAbove />
  {#if signIn.message}<p role="status" class="text-sm">{signIn.message}</p>{/if}
</div>
