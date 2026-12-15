export async function loadGameLobby() {
  return (await import("#lib/components/lobby/GameLobby.svelte")).default;
}
