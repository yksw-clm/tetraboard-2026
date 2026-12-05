import type { ShogiSprites } from "../shogiPieceImages";
import upKing from "../../assets/sets/dark/black_king2.png";
import upRoyalKing from "../../assets/sets/dark/black_king.png";
import upBishop from "../../assets/sets/dark/black_bishop.png";
import upPromotedBishop from "../../assets/sets/dark/black_horse.png";
import upKnight from "../../assets/sets/dark/black_knight.png";
import upPromotedKnight from "../../assets/sets/dark/black_prom_knight.png";
import upLance from "../../assets/sets/dark/black_lance.png";
import upPromotedLance from "../../assets/sets/dark/black_prom_lance.png";
import upDeadKing from "../../assets/sets/dark/black_blank.png";
import upRook from "../../assets/sets/dark/black_rook.png";
import upDragon from "../../assets/sets/dark/black_dragon.png";
import upGold from "../../assets/sets/dark/black_gold.png";
import upSilver from "../../assets/sets/dark/black_silver.png";
import upPromotedSilver from "../../assets/sets/dark/black_prom_silver.png";
import upPawn from "../../assets/sets/dark/black_pawn.png";
import upPromotedPawn from "../../assets/sets/dark/black_prom_pawn.png";
import downKing from "../../assets/sets/dark/white_king2.png";
import downRoyalKing from "../../assets/sets/dark/white_king.png";
import downBishop from "../../assets/sets/dark/white_bishop.png";
import downPromotedBishop from "../../assets/sets/dark/white_horse.png";
import downKnight from "../../assets/sets/dark/white_knight.png";
import downPromotedKnight from "../../assets/sets/dark/white_prom_knight.png";
import downLance from "../../assets/sets/dark/white_lance.png";
import downPromotedLance from "../../assets/sets/dark/white_prom_lance.png";
import downDeadKing from "../../assets/sets/dark/white_blank.png";
import downRook from "../../assets/sets/dark/white_rook.png";
import downDragon from "../../assets/sets/dark/white_dragon.png";
import downGold from "../../assets/sets/dark/white_gold.png";
import downSilver from "../../assets/sets/dark/white_silver.png";
import downPromotedSilver from "../../assets/sets/dark/white_prom_silver.png";
import downPawn from "../../assets/sets/dark/white_pawn.png";
import downPromotedPawn from "../../assets/sets/dark/white_prom_pawn.png";

export const sprites: ShogiSprites = {
  up: {
    king: upKing,
    royalKing: upRoyalKing,
    bishop: upBishop,
    promotedBishop: upPromotedBishop,
    knight: upKnight,
    promotedKnight: upPromotedKnight,
    lance: upLance,
    promotedLance: upPromotedLance,
    deadKing: upDeadKing,
    rook: upRook,
    dragon: upDragon,
    gold: upGold,
    silver: upSilver,
    promotedSilver: upPromotedSilver,
    pawn: upPawn,
    promotedPawn: upPromotedPawn,
  },
  down: {
    king: downKing,
    royalKing: downRoyalKing,
    bishop: downBishop,
    promotedBishop: downPromotedBishop,
    knight: downKnight,
    promotedKnight: downPromotedKnight,
    lance: downLance,
    promotedLance: downPromotedLance,
    deadKing: downDeadKing,
    rook: downRook,
    dragon: downDragon,
    gold: downGold,
    silver: downSilver,
    promotedSilver: downPromotedSilver,
    pawn: downPawn,
    promotedPawn: downPromotedPawn,
  },
};
