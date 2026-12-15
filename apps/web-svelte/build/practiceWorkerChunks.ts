import type { Plugin } from "vite";

const workers = {
  fourShogi: "four-shogi",
  shogi: "shogi",
  gomoku: "gomoku",
  reversi: "reversi",
  fourGomoku: "four-gomoku",
  fourReversi: "four-reversi",
};
const gameModule = /\/packages\/(four-reversi|four-shogi|reversi|shogi|gomoku|four-gomoku)\/src\//;

function hasImplementation(code: string | null | undefined) {
  // Rolldown は削除したモジュールにも region を残します。
  return Boolean(code?.replace(/\/\/#(?:end)?region[^\n]*\n?/g, "").trim());
}

export function practiceWorkerChunks(): Plugin {
  return {
    name: "practice-worker-chunk-boundaries",
    generateBundle(_options, bundle) {
      const chunks = Object.values(bundle).filter((output) => output.type === "chunk");
      const entry = chunks.find((chunk) => chunk.isEntry);
      const game = Object.entries(workers).find(([name]) =>
        entry?.facadeModuleId?.endsWith(`/lib/practice/${name}CpuWorker.ts`),
      )?.[1];
      if (!game) return;
      for (const chunk of chunks) {
        for (const [id, info] of Object.entries(chunk.modules)) {
          const owner = gameModule.exec(id)?.[1];
          if (owner && owner !== game && hasImplementation(info.code))
            this.error(`${game} practice CPU Worker loads ${id}`);
        }
      }
      this.info(`Checked ${game} practice CPU Worker: ${chunks.length} chunk(s)`);
    },
  };
}
