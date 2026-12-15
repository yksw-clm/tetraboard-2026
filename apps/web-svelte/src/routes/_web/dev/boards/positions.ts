import * as shogi from "@tetraboard/shogi";
import * as four from "@tetraboard/four-shogi/game";
import type { FourShogiAction } from "@tetraboard/shogi-ui/types";
import { shogiSquareName } from "@tetraboard/shogi-ui/presentation";

export type Scene = "initial" | "selected" | "promotion" | "hand";
type Game = shogi.ShogiState | four.FourShogiState;

const pawnExchange = [
  "E7E6",
  "B4C4",
  "E3E4",
  "H6G6",
  "E6E5",
  "B6C6",
  "D2D3",
  "H4G4",
  "E5E4",
  "C5D5",
  "F2F3",
  "G5F5",
];
const bishopExchange = ["C7C6", "G3G4", "B8H2", "G1H2"];
const advancePawn = ["E7E6", "E3E4", "E6E5", "A3A4", "E5E4", "B3B4"];

export function examplePosition(standard: boolean, scene: Scene): Game {
  const players = { south: "s", north: "n", west: "w", east: "e" };
  let game: Game = standard
    ? shogi.createInitialState({ players })
    : four.createInitialState({ mode: "singles", players });
  if (scene === "initial" || scene === "selected") return game;
  const moves = standard ? (scene === "promotion" ? advancePawn : bishopExchange) : pawnExchange;
  for (const move of moves) {
    const action = availability(game).legalActions.find(
      (a) =>
        a.type === "movePiece" &&
        !a.promote &&
        shogiSquareName(a.from) + shogiSquareName(a.to) === move,
    );
    const result = action && play(game, action);
    if (!result?.ok) throw new Error(`見本の着手 ${move} ができません`);
    game = result.state;
  }
  return game;
}

export function availability(game: Game) {
  return "mode" in game
    ? { ...four.getActionAvailability(game), checkState: four.getCheckState(game) }
    : { ...shogi.getActionAvailability(game), checkState: shogi.getCheckState(game) };
}
export function play(game: Game, action: FourShogiAction) {
  if (game.status !== "playing") return;
  if (!("mode" in game)) return shogi.applyAction(game, game.turn, action);
  if (action.type === "movePiece") return four.applyAction(game, game.turn, action);
  const kind = four.handPieceKinds.find((kind) => kind === action.pieceKind);
  if (kind) return four.applyAction(game, game.turn, { ...action, pieceKind: kind });
}
