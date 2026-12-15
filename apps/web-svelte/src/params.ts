import { defineParams } from "@sveltejs/kit/params";
import { match as lobby } from "./params/lobbyGame.ts";
import { match as practice } from "./params/practiceGame.ts";

export const params = defineParams({
  lobbyGame: (value) => (lobby(value) ? value : undefined),
  practiceGame: (value) => (practice(value) ? value : undefined),
});
