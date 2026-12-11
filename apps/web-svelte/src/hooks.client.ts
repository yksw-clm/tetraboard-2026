import type { ClientInit } from "@sveltejs/kit/hooks";
import { startClientErrors } from "#lib/client/clientErrors.ts";
import { startVisits } from "#lib/client/visits.ts";

// 画面の起動ごとに 1 回だけ。訪問は HTML の目印があるときだけ送る（ADR 0014）。
export const init: ClientInit = () => {
  startClientErrors();
  startVisits();
};
