<script lang="ts" module>
  /** 画像がない人のプリセットの色 */
  export const avatarTones = {
    blue: "linear-gradient(135deg, #7cc3f5, #0866b8)",
    red: "linear-gradient(135deg, #ff8a88, #c80a08)",
    green: "linear-gradient(135deg, #9fd56b, #2d6b0c)",
    purple: "linear-gradient(135deg, #e3d6ff, #8b5cf6)",
    gray: "linear-gradient(135deg, #7a8580, #15201a)",
    gold: "linear-gradient(135deg, #ffe7a3, #f2bc3b)",
  } as const;
  export type AvatarTone = keyof typeof avatarTones;
</script>

<script lang="ts">
  // プレイヤーのアイコン。どこでも円形にする（オーナーの指示）。
  // 席の色を見せたいときは ring に色を渡すと、白い隙間の外側に色の縁を付ける。
  let {
    size = 36,
    src,
    alt = "",
    tone = "blue",
    ring,
    vacant = false,
  }: {
    /** 直径（px）。24 / 28 / 36 / 46 / 64 / 96 を使う */
    size?: number;
    /** 画像の URL。ないときは tone の色に人の形を出す */
    src?: string;
    /** 画像の代わりの文字。名前を横に出すときは空にする */
    alt?: string;
    tone?: AvatarTone;
    /** 席の色（CSS の色） */
    ring?: string;
    /** 空き席 */
    vacant?: boolean;
  } = $props();

  const background = $derived(vacant ? "var(--tb-color-bg)" : avatarTones[tone]);
  const ringColor = $derived(vacant ? "var(--tb-color-line-strong)" : ring);
</script>

<span
  class="avatar"
  style:width="{size}px"
  style:height="{size}px"
  style:background
  style:box-shadow={ringColor ? `0 0 0 2px #fff, 0 0 0 3.5px ${ringColor}` : undefined}
  role={src && alt ? "img" : undefined}
  aria-label={src && alt ? alt : undefined}
  aria-hidden={src && alt ? undefined : "true"}
>
  {#if src && !vacant}
    <img {src} alt="" width={size} height={size} loading="lazy" decoding="async" />
  {:else}
    <svg
      class={{ vacant }}
      width="74%"
      height="74%"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <circle cx="12" cy="9" r="4.5" />
      <path d="M3 24c0-5 4-8.5 9-8.5s9 3.5 9 8.5z" />
    </svg>
  {/if}
</span>

<style>
  .avatar {
    display: inline-flex;
    flex: none;
    align-items: flex-end;
    justify-content: center;
    overflow: hidden;
    border-radius: 50%;
    color: rgb(255 255 255 / 85%);
  }
  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  svg.vacant {
    color: var(--tb-color-off);
  }
</style>
