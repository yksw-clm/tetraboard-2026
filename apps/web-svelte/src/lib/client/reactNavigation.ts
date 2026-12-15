// React Router の履歴項目に置き換えてから、同じ項目を React で読み直す。
export function replaceReactPage(path: string, usr: Record<string, unknown>) {
  window.history.replaceState({ usr }, "", path);
  window.location.reload();
}
