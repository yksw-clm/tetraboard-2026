import { mkdir, writeFile } from "node:fs/promises";
import type { Plugin } from "vite";

const gomokuBoardModules = [
  "/features/room/GomokuBoard.tsx",
  "/shared/ui/GomokuBoardSvg.tsx",
  "/shared/gomokuPalettes.ts",
];

const practiceGames = {
  "four-gomoku": "FourGomoku",
  "four-reversi": "FourReversi",
  "four-shogi": "FourShogi",
  gomoku: "Gomoku",
  reversi: "Reversi",
  shogi: "Shogi",
};

const gameModule = /\/packages\/(four-reversi|four-shogi|reversi|shogi|gomoku|four-gomoku)\/src\//;
export const practiceCpuImplementation =
  /\/packages\/(?:four-reversi|four-shogi|reversi|shogi|gomoku|four-gomoku)\/src\/cpu[^/]*\.ts$/;

export const practiceCpuChunkGroups = Object.entries(practiceGames).map(([game, name]) => ({
  name: `${name}PracticeCpu`,
  test: (id: string) => gameModule.exec(id)?.[1] === game && practiceCpuImplementation.test(id),
  includeDependenciesRecursively: false,
}));

function practiceCpuModule(name: string, kind: "Action" | "Worker") {
  return `/features/practice/${name[0].toLowerCase()}${name.slice(1)}Cpu${kind}.ts`;
}

export const gomokuBoardChunkGroup = {
  name: "GomokuBoard",
  test: (id: string) => gomokuBoardModules.some((suffix) => id.endsWith(suffix)),
  includeDependenciesRecursively: false,
};

/** ビルドされた静的依存を検査し、ゲーム画面の遅延読み込みを維持する。 */
function hasImplementation(code: string | null | undefined): boolean {
  // Rolldownはtree-shake済みモジュールにもregionとReact Compilerの共通runtime初期化を記録する。
  return Boolean(
    code
      ?.replace(/\/\/#(?:end)?region[^\n]*\n?/g, "")
      .replace(/var import_compiler_runtime = require_compiler_runtime\(\);/g, "")
      .trim(),
  );
}
export function practiceWorkerChunks(): Plugin {
  return {
    name: "practice-worker-chunk-boundaries",
    generateBundle(_options, bundle) {
      const chunks = Object.values(bundle).filter((output) => output.type === "chunk");
      const entry = chunks.find((chunk) => chunk.isEntry);
      const game = Object.entries(practiceGames).find(([, name]) =>
        entry?.facadeModuleId?.endsWith(practiceCpuModule(name, "Worker")),
      )?.[0];
      if (!game) return;
      for (const chunk of chunks) {
        for (const [id, info] of Object.entries(chunk.modules)) {
          const owner = gameModule.exec(id)?.[1];
          if (owner && owner !== game && hasImplementation(info.code))
            this.error(`${game} practice CPU Worker loads ${id}`);
        }
      }
    },
  };
}

export function gameChunks(): Plugin {
  return {
    name: "game-chunk-boundaries",
    async generateBundle(_options, bundle) {
      const chunks = Object.values(bundle).filter((output) => output.type === "chunk");
      const dependencies = (file: string, seen = new Set<string>()): Set<string> => {
        if (seen.has(file)) return seen;
        seen.add(file);
        const chunk = chunks.find((entry) => entry.fileName === file);
        for (const dependency of chunk?.imports ?? []) dependencies(dependency, seen);
        return seen;
      };
      const modulesFor = (file: string) =>
        [...dependencies(file)].flatMap((dependency) => {
          const chunk = chunks.find((entry) => entry.fileName === dependency);
          return Object.entries(chunk?.modules ?? {})
            .filter(([, info]) => hasImplementation(info.code))
            .map(([id]) => id);
        });
      const fallbackFiles = new Set<string>();
      const fallbackDependencies = new Map<string, Set<string>>();
      for (const [game, name] of Object.entries(practiceGames)) {
        const action = practiceCpuModule(name, "Action");
        const fallback = chunks.find(
          (chunk) =>
            chunk.isDynamicEntry && Object.keys(chunk.modules).some((id) => id.endsWith(action)),
        );
        if (!fallback) this.error(`Missing lazy ${game} practice CPU fallback`);
        fallbackFiles.add(fallback.fileName);
        fallbackDependencies.set(game, dependencies(fallback.fileName));
        if (
          modulesFor(fallback.fileName).some((id) => {
            const owner = gameModule.exec(id)?.[1];
            return owner && owner !== game;
          })
        )
          this.error(`${game} practice CPU fallback statically loads another game`);
      }
      const pageDependencies = new Set<string>();
      for (const chunk of chunks) {
        if (!fallbackFiles.has(chunk.fileName) && (chunk.isEntry || chunk.isDynamicEntry))
          dependencies(chunk.fileName, pageDependencies);
      }
      for (const chunk of chunks) {
        for (const [id, info] of Object.entries(chunk.modules)) {
          const game = gameModule.exec(id)?.[1];
          if (
            game &&
            practiceCpuImplementation.test(id) &&
            hasImplementation(info.code) &&
            !(
              fallbackDependencies.get(game)?.has(chunk.fileName) &&
              !pageDependencies.has(chunk.fileName)
            )
          ) {
            this.error(`CPU implementation emitted in ${chunk.fileName}: ${id}`);
          }
        }
      }
      const entries = [
        "FourGomokuRoomDetail",
        "FourGomokuMatchReplayView",
        "GomokuRoomDetail",
        "GomokuMatchReplayView",
        "ReversiRoomDetail",
        "ReversiMatchReplayView",
        "FourReversiRoomDetail",
        "FourShogiRoomDetail",
        "FourReversiMatchReplayView",
        "FourShogiMatchReplayView",
        "fourShogiMatchReplay",
        "ShogiRoomDetail",
        "ShogiMatchReplayView",
        "standardShogiMatchReplay",
        ...Object.values(practiceGames).map((name) => `${name}PracticeView`),
      ];
      const main = chunks.find((chunk) => chunk.isEntry);
      if (!main) this.error("Missing Web entry chunk");
      const initialModules = modulesFor(main.fileName);
      const practicePage = chunks.find((chunk) =>
        Object.keys(chunk.modules).some((id) => id.endsWith("/practice/PracticePage.tsx")),
      );
      if (
        !practicePage?.isDynamicEntry ||
        modulesFor(practicePage.fileName).some(
          (id) => gameModule.test(id) || /\/features\/room\/\w+RoomBoard\.tsx$/.test(id),
        )
      )
        this.error("PracticePage must load game implementations and boards lazily");
      const gomokuBoard = chunks.find((chunk) =>
        Object.keys(chunk.modules).some(gomokuBoardChunkGroup.test),
      );
      if (
        !gomokuBoard ||
        !gomokuBoardModules.every((suffix) =>
          Object.entries(gomokuBoard.modules).some(
            ([id, info]) => id.endsWith(suffix) && hasImplementation(info.code),
          ),
        ) ||
        gomokuBoard.viteMetadata?.importedCss.size
      ) {
        this.error("GomokuBoard must contain its SVG and palettes without a separate stylesheet");
      }
      const appearanceChoices = chunks.find((chunk) =>
        chunk.facadeModuleId?.endsWith("/BoardAppearanceChoiceGroups.tsx"),
      );
      if (
        !appearanceChoices?.isDynamicEntry ||
        chunks.some((chunk) => chunk.imports.includes(appearanceChoices.fileName)) ||
        ![
          "BoardAppearanceRadioGroup",
          "GomokuAppearanceChoices",
          "ReversiAppearanceChoices",
          "ShogiAppearanceChoices",
          "ShogiAppearancePreviews",
        ].every((component) =>
          Object.keys(appearanceChoices.modules).some((id) => id.endsWith(`/${component}.tsx`)),
        )
      ) {
        this.error("Board appearance choices and previews must share one lazy entry");
      }
      // ロビー自体も遅延読み込みされるため、各ページの静的依存まで調べます。
      const lobbyModules = chunks
        .filter((chunk) =>
          Object.keys(chunk.modules).some((id) => /\/features\/lobby\/\w*LobbyPage\.tsx$/.test(id)),
        )
        .flatMap((chunk) => modulesFor(chunk.fileName));
      for (const component of ["GomokuBoard", "ShogiPiece", "shogiPieceImages"]) {
        if (
          [...initialModules, ...lobbyModules].some(
            (id) =>
              id.includes(`/features/room/${component}.`) ||
              id.includes(`/packages/shogi-ui/src/${component}.`),
          )
        )
          this.error(`Lobby must not statically load room board assets: ${component}`);
      }
      for (const entry of entries) {
        const directory = entry.endsWith("PracticeView") ? "practice" : "room";
        const suffix = `/features/${directory}/${entry}.${entry.endsWith("MatchReplay") ? "ts" : "tsx"}`;
        const chunk = chunks.find((output) =>
          Object.keys(output.modules).some((id) => id.endsWith(suffix)),
        );
        if (!chunk?.isDynamicEntry || initialModules.some((id) => id.endsWith(suffix)))
          this.error(`${entry} must be a lazy entry`);
        if (entry.includes("Gomoku") && !dependencies(chunk.fileName).has(gomokuBoard.fileName)) {
          this.error(`${entry} must use the shared GomokuBoard chunk`);
        }
        const own = entry.startsWith("FourGomoku")
          ? "four-gomoku"
          : entry.startsWith("Gomoku")
            ? "gomoku"
            : entry.startsWith("Reversi")
              ? "reversi"
              : entry.includes("Reversi")
                ? "four-reversi"
                : entry.startsWith("Four") || entry.startsWith("four")
                  ? "four-shogi"
                  : "shogi";
        for (const other of [
          "reversi",
          "four-reversi",
          "four-shogi",
          "shogi",
          "gomoku",
          "four-gomoku",
        ]) {
          if (
            other !== own &&
            modulesFor(chunk.fileName).some((id) => id.includes(`/packages/${other}/src/`))
          )
            this.error(`${entry} statically loads ${other}`);
        }
      }
      const rulesRoute = chunks.find((chunk) =>
        Object.keys(chunk.modules).some((id) => id.endsWith("/fourShogiRulesRoute.ts")),
      );
      if (
        !rulesRoute?.isDynamicEntry ||
        chunks.some((chunk) => chunk.imports.includes(rulesRoute.fileName))
      )
        this.error("The four-shogi rules page must be a lazy entry");
      const eagerBoard = [
        ...initialModules,
        ...lobbyModules,
        ...modulesFor(rulesRoute.fileName),
      ].find((id) =>
        /\/(?:packages\/protocol\/src\/(?:board|boardLinks)\.ts|features\/board\/(?:BoardPages\.tsx|boardTimelineVisit\.ts))$/.test(
          id,
        ),
      );
      if (eagerBoard)
        this.error(`Initial pages must not statically load board implementation: ${eagerBoard}`);
      for (const module of [
        "FourShogiRulesPage.tsx",
        "FourShogiRuleDiagrams.tsx",
        "fourShogiRulesMetadata.ts",
      ]) {
        if (!Object.keys(rulesRoute.modules).some((id) => id.endsWith(`/${module}`)))
          this.error(`${module} must be emitted with the four-shogi rules page`);
      }
      const report = chunks.map((chunk) => ({
        file: chunk.fileName,
        entry: chunk.isEntry,
        dynamicEntry: chunk.isDynamicEntry,
        imports: chunk.imports,
        dynamicImports: chunk.dynamicImports,
        modules: Object.entries(chunk.modules)
          .filter(([, info]) => hasImplementation(info.code))
          .map(([id]) => id),
      }));
      await mkdir("node_modules/.tmp", { recursive: true });
      await writeFile("node_modules/.tmp/game-chunks.json", JSON.stringify(report, null, 2));
      console.info(
        "Game chunk boundaries: lazy live, replay and practice entries, isolated practice CPUs",
      );
    },
  };
}
