import { shogiAppearances, type ShogiAppearanceId } from "@tetraboard/shogi-ui/presentation";
import boardWood from "@tetraboard/shogi-ui/assets/board-wood.webp";
import classic from "@tetraboard/shogi-ui/assets/up/up_pawn.png";
import futamoji from "@tetraboard/shogi-ui/assets/sets/futamoji/black_pawn.png";
import dark from "@tetraboard/shogi-ui/assets/sets/dark/black_pawn.png";

const pawns = { classic, futamoji, dark };

export default function ShogiAppearancePreview({ id }: { id: ShogiAppearanceId }) {
  const { face, lines } = shogiAppearances[id];
  return (
    <span
      className="grid size-full place-items-center rounded-[inherit] border border-solid bg-cover"
      style={{
        backgroundColor: face,
        borderColor: lines,
        backgroundImage: id === "classic" ? `url("${boardWood}")` : undefined,
      }}
    >
      <img className="w-6 aspect-[140/148] object-contain" src={pawns[id]} alt="" />
    </span>
  );
}
