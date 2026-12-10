import { getLegalMoves, type Color, type Position, type ReversiState } from "@tetraboard/reversi";

type PlayingState = Extract<ReversiState, { status: "playing" }>;
type RootMove = { position: Position; diff: number };

const size = 8;
const squareCount = size ** 2;
const scoreLimit = squareCount + 1;
const lowBits = Array.from({ length: squareCount }, (_, i) => (i < 32 ? 1 << i : 0));
const highBits = Array.from({ length: squareCount }, (_, i) => (i >= 32 ? 1 << (i - 32) : 0));
const directions = [-1, 0, 1].flatMap((dy) =>
  [-1, 0, 1].filter((dx) => dx !== 0 || dy !== 0).map((dx) => ({ dx, dy })),
);

function squareIndex({ x, y }: Position): number {
  return size * y + x;
}

const rays = Array.from({ length: squareCount }, (_, i) => {
  const ascending: { low: number; high: number }[] = [];
  const descending: { low: number; high: number }[] = [];
  for (const { dx, dy } of directions) {
    let x = (i % size) + dx;
    let y = Math.floor(i / size) + dy;
    let low = 0;
    let high = 0;
    let length = 0;
    while (x >= 0 && x < size && y >= 0 && y < size) {
      const square = size * y + x;
      low |= lowBits[square];
      high |= highBits[square];
      length++;
      x += dx;
      y += dy;
    }
    if (length >= 2) (size * dy + dx > 0 ? ascending : descending).push({ low, high });
  }
  return { ascending, descending };
});

function squarePriority(index: number): number {
  const x = index % size;
  const y = Math.floor(index / size);
  const horizontal = Math.min(x, size - 1 - x);
  const vertical = Math.min(y, size - 1 - y);
  if (horizontal === 0 && vertical === 0) return 0;
  if (horizontal <= 1 && vertical <= 1) return 3;
  return horizontal === 0 || vertical === 0 ? 1 : 2;
}

function popcount(bits: number): number {
  bits -= (bits >>> 1) & 0x55555555;
  bits = (bits & 0x33333333) + ((bits >>> 2) & 0x33333333);
  bits = (bits + (bits >>> 4)) & 0x0f0f0f0f;
  return Math.imul(bits, 0x01010101) >>> 24;
}

const entrySize = 7;
const exact = 1;
const lower = 2;
const upper = 3;

function createSearch(state: PlayingState) {
  let playerLow = 0;
  let playerHigh = 0;
  let opponentLow = 0;
  let opponentHigh = 0;
  const emptySquares: number[] = [];
  for (const [y, row] of state.board.entries()) {
    for (const [x, cell] of row.entries()) {
      const square = size * y + x;
      if (cell === null) emptySquares.push(square);
      else if (cell === state.turn) {
        playerLow |= lowBits[square];
        playerHigh |= highBits[square];
      } else {
        opponentLow |= lowBits[square];
        opponentHigh |= highBits[square];
      }
    }
  }
  const moveOrder = emptySquares.toSorted((a, b) => squarePriority(a) - squarePriority(b));
  const tableCapacity = 1 << Math.min(17, emptySquares.length + 3);
  const table = new Int32Array(entrySize * tableCapacity);
  let flippedLow = 0;
  let flippedHigh = 0;

  function findFlips(
    square: number,
    ownLow: number,
    ownHigh: number,
    foeLow: number,
    foeHigh: number,
  ): boolean {
    let low = 0;
    let high = 0;
    const { ascending, descending } = rays[square];
    // 相手の石でない最初のマスが自分の石なら、その手前にある石を返します。
    for (const ray of ascending) {
      const stopLow = ray.low & ~foeLow;
      if (stopLow !== 0) {
        const stop = stopLow & -stopLow;
        if ((stop & ownLow) !== 0) low |= ray.low & (stop - 1);
      } else {
        const stopHigh = ray.high & ~foeHigh;
        const stop = stopHigh & -stopHigh;
        if ((stop & ownHigh) !== 0) {
          low |= ray.low;
          high |= ray.high & (stop - 1);
        }
      }
    }
    for (const ray of descending) {
      const stopHigh = ray.high & ~foeHigh;
      if (stopHigh !== 0) {
        const stop = 0x80000000 >>> Math.clz32(stopHigh);
        if ((stop & ownHigh) !== 0) high |= ray.high & (-2 * stop);
      } else {
        const stopLow = ray.low & ~foeLow;
        const stop = 0x80000000 >>> Math.clz32(stopLow);
        if (stopLow !== 0 && (stop & ownLow) !== 0) {
          high |= ray.high;
          low |= ray.low & (-2 * stop);
        }
      }
    }
    flippedLow = low;
    flippedHigh = high;
    return (low | high) !== 0;
  }

  function search(
    ownLow: number,
    ownHigh: number,
    foeLow: number,
    foeHigh: number,
    empties: number,
    alpha: number,
    beta: number,
    passed = false,
  ): number {
    if (empties === 0)
      return popcount(ownLow) + popcount(ownHigh) - popcount(foeLow) - popcount(foeHigh);

    let entry = -1;
    let preferred = -1;
    if (empties >= 4) {
      const hash =
        Math.imul(ownLow, 0x9e3779b1) ^
        Math.imul(ownHigh, 0x85ebca77) ^
        Math.imul(foeLow, 0xc2b2ae3d) ^
        Math.imul(foeHigh, 0x27d4eb2f);
      entry = entrySize * ((hash ^ (hash >>> 16)) & (tableCapacity - 1));
      const bound = table[entry + 4];
      if (
        bound !== 0 &&
        table[entry] === ownLow &&
        table[entry + 1] === ownHigh &&
        table[entry + 2] === foeLow &&
        table[entry + 3] === foeHigh
      ) {
        const diff = table[entry + 5];
        if (
          bound === exact ||
          (bound === lower && diff >= beta) ||
          (bound === upper && diff <= alpha)
        )
          return diff;
        preferred = table[entry + 6];
      }
    }

    const occupiedLow = ownLow | foeLow;
    const occupiedHigh = ownHigh | foeHigh;
    const originalAlpha = alpha;
    let best = -scoreLimit;
    let bestMove = -1;
    for (let index = preferred >= 0 ? -1 : 0; index < moveOrder.length; index++) {
      const square = index < 0 ? preferred : moveOrder[index];
      if (index >= 0 && square === preferred) continue;
      const low = lowBits[square];
      const high = highBits[square];
      if (((occupiedLow & low) | (occupiedHigh & high)) !== 0) continue;
      if (!findFlips(square, ownLow, ownHigh, foeLow, foeHigh)) continue;
      const diff = -search(
        foeLow ^ flippedLow,
        foeHigh ^ flippedHigh,
        ownLow | flippedLow | low,
        ownHigh | flippedHigh | high,
        empties - 1,
        -beta,
        -alpha,
      );
      if (diff > best) {
        best = diff;
        bestMove = square;
      }
      alpha = Math.max(alpha, best);
      if (alpha >= beta) break;
    }

    if (bestMove < 0) {
      if (passed)
        return popcount(ownLow) + popcount(ownHigh) - popcount(foeLow) - popcount(foeHigh);
      return -search(foeLow, foeHigh, ownLow, ownHigh, empties, -beta, -alpha, true);
    }
    if (entry >= 0) {
      // ハッシュが衝突しても盤面と手番が一致した値だけを再利用します。
      table[entry] = ownLow;
      table[entry + 1] = ownHigh;
      table[entry + 2] = foeLow;
      table[entry + 3] = foeHigh;
      table[entry + 4] = best <= originalAlpha ? upper : best >= beta ? lower : exact;
      table[entry + 5] = best;
      table[entry + 6] = bestMove;
    }
    return best;
  }

  function scoreMove(position: Position, alpha = -scoreLimit): RootMove {
    const square = squareIndex(position);
    if (!findFlips(square, playerLow, playerHigh, opponentLow, opponentHigh))
      throw new Error("Engine move has no captured stones");
    const diff = -search(
      opponentLow ^ flippedLow,
      opponentHigh ^ flippedHigh,
      playerLow | flippedLow | lowBits[square],
      playerHigh | flippedHigh | highBits[square],
      emptySquares.length - 1,
      -scoreLimit,
      -alpha,
    );
    return { position, diff: diff || 0 };
  }

  function finalCounts({ position, diff }: RootMove): Record<Color, number> {
    const opening = squareIndex(position);
    findFlips(opening, playerLow, playerHigh, opponentLow, opponentHigh);
    let ownLow = opponentLow ^ flippedLow;
    let ownHigh = opponentHigh ^ flippedHigh;
    let foeLow = playerLow | flippedLow | lowBits[opening];
    let foeHigh = playerHigh | flippedHigh | highBits[opening];
    let ownColor = state.turn === "black" ? "white" : "black";
    let empties = emptySquares.length - 1;
    let optimal = -diff;
    let passed = false;

    while (empties > 0) {
      let hadLegalMove = false;
      let played = false;
      // 最善値を保てる手を盤面の走査順に選び、終局の石数を求めます。
      for (const square of emptySquares) {
        const low = lowBits[square];
        const high = highBits[square];
        if ((((ownLow | foeLow) & low) | ((ownHigh | foeHigh) & high)) !== 0) continue;
        if (!findFlips(square, ownLow, ownHigh, foeLow, foeHigh)) continue;
        hadLegalMove = true;
        const nextLow = foeLow ^ flippedLow;
        const nextHigh = foeHigh ^ flippedHigh;
        const movedLow = ownLow | flippedLow | low;
        const movedHigh = ownHigh | flippedHigh | high;
        if (
          -search(nextLow, nextHigh, movedLow, movedHigh, empties - 1, -optimal, 1 - optimal) <
          optimal
        )
          continue;
        ownLow = movedLow;
        ownHigh = movedHigh;
        foeLow = nextLow;
        foeHigh = nextHigh;
        empties--;
        played = true;
        break;
      }
      if (hadLegalMove && !played) throw new Error("No move preserves the exact endgame score");
      if (!played && passed) break;
      [ownLow, foeLow] = [foeLow, ownLow];
      [ownHigh, foeHigh] = [foeHigh, ownHigh];
      ownColor = ownColor === "black" ? "white" : "black";
      optimal = -optimal;
      passed = !played;
    }

    const own = popcount(ownLow) + popcount(ownHigh);
    const foe = popcount(foeLow) + popcount(foeHigh);
    return ownColor === "black" ? { black: own, white: foe } : { black: foe, white: own };
  }

  return { scoreMove, finalCounts };
}

/** 脱落のない進行中の局面について、各合法手の終局時の石差を返します。 */
export function solveReversi(state: PlayingState, positions = getLegalMoves(state)) {
  const { scoreMove, finalCounts } = createSearch(state);
  return { moves: positions.map((position) => scoreMove(position)), finalCounts };
}

export function findBestReversiMoves(state: PlayingState, positions: readonly Position[]) {
  const { scoreMove, finalCounts } = createSearch(state);
  const moves: RootMove[] = [];
  const ordered = positions.toSorted(
    (a, b) => squarePriority(squareIndex(a)) - squarePriority(squareIndex(b)),
  );
  for (const position of ordered) {
    const second = moves[1];
    // 次善を上回る手だけに正確な値が必要です。次善以下なら探索を打ち切れます。
    const candidate = scoreMove(position, second?.diff);
    if (second && candidate.diff <= second.diff) continue;
    moves.push(candidate);
    moves.sort((a, b) => b.diff - a.diff);
    if (moves.length > 2) moves.pop();
  }
  return { moves, finalCounts };
}
