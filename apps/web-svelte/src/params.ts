import { defineParams } from "@sveltejs/kit/params";
import { match } from "./params/lobbyGame.ts";

export const params = defineParams({ lobbyGame: (value) => (match(value) ? value : undefined) });
