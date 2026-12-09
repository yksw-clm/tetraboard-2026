import type { ShogiSprites } from "../shogiPieceImages";
import upKing from "../../assets/sets/futamoji/black_king2.png";
import upRoyalKing from "../../assets/sets/futamoji/black_king.png";
import upBishop from "../../assets/sets/futamoji/black_bishop.png";
import upPromotedBishop from "../../assets/sets/futamoji/black_horse.png";
import upKnight from "../../assets/sets/futamoji/black_knight.png";
import upPromotedKnight from "../../assets/sets/futamoji/black_prom_knight.png";
import upLance from "../../assets/sets/futamoji/black_lance.png";
import upPromotedLance from "../../assets/sets/futamoji/black_prom_lance.png";
import upDeadKing from "../../assets/sets/futamoji/black_blank.png";
import upRook from "../../assets/sets/futamoji/black_rook.png";
import upDragon from "../../assets/sets/futamoji/black_dragon.png";
import upGold from "../../assets/sets/futamoji/black_gold.png";
import upSilver from "../../assets/sets/futamoji/black_silver.png";
import upPromotedSilver from "../../assets/sets/futamoji/black_prom_silver.png";
import upPawn from "../../assets/sets/futamoji/black_pawn.png";
import upPromotedPawn from "../../assets/sets/futamoji/black_prom_pawn.png";
import downKing from "../../assets/sets/futamoji/white_king2.png";
import downRoyalKing from "../../assets/sets/futamoji/white_king.png";
import downBishop from "../../assets/sets/futamoji/white_bishop.png";
import downPromotedBishop from "../../assets/sets/futamoji/white_horse.png";
import downKnight from "../../assets/sets/futamoji/white_knight.png";
import downPromotedKnight from "../../assets/sets/futamoji/white_prom_knight.png";
import downLance from "../../assets/sets/futamoji/white_lance.png";
import downPromotedLance from "../../assets/sets/futamoji/white_prom_lance.png";
import downDeadKing from "../../assets/sets/futamoji/white_blank.png";
import downRook from "../../assets/sets/futamoji/white_rook.png";
import downDragon from "../../assets/sets/futamoji/white_dragon.png";
import downGold from "../../assets/sets/futamoji/white_gold.png";
import downSilver from "../../assets/sets/futamoji/white_silver.png";
import downPromotedSilver from "../../assets/sets/futamoji/white_prom_silver.png";
import downPawn from "../../assets/sets/futamoji/white_pawn.png";
import downPromotedPawn from "../../assets/sets/futamoji/white_prom_pawn.png";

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
