import { getContext, setContext, type Snippet } from "svelte";
type BoardStatus = { status?: Snippet; overlay?: Snippet };
const statusKey = Symbol();
export function provideBoardStatus(value: BoardStatus) {
  setContext(statusKey, value);
}
export function boardStatus() {
  return getContext<BoardStatus>(statusKey) ?? {};
}
