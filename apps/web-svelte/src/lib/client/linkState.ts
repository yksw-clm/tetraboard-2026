import { goto } from "$app/navigation";

export function followWithState(event: MouseEvent, path: string, state: App.PageState) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
    return;
  event.preventDefault();
  void goto(path, { state });
}
