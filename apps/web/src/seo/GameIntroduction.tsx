import { Link, useInRouterContext } from "react-router";
import {
  fourShogiRulesPath,
  gameCapacity,
  gameCatalog,
  type GameId,
} from "@tetraboard/protocol/games";
import { tournamentListPath } from "@tetraboard/protocol/tournament-pages";
import { lobbyMetadata } from "@tetraboard/protocol/lobby-metadata";
import { lobbyQuestions } from "./lobbyQuestions";

const fourShogiLinks = [
  { path: fourShogiRulesPath, label: "ルールを詳しく見る" },
  { path: tournamentListPath, label: "大会の日程と結果" },
];

export function GameIntroduction({ game }: { game: GameId }) {
  const content = lobbyMetadata[game];
  const inRouter = useInRouterContext();
  const questions = lobbyQuestions[game];
  const { name, hasModes } = gameCatalog[game];
  const capacity = gameCapacity(game);
  const friend = capacity === 2 ? "友達" : "友人";
  const inviteTwoPlayers = game === "shogi" || game === "gomoku";
  return (
    <section
      aria-label={`${name}の紹介`}
      className={`rounded-lg border border-solid border-lobby-footer-line p-5 leading-relaxed ${questions ? "bg-white" : ""}`}
    >
      <h2 className="text-xl font-bold">{content.introductionHeading ?? "ゲーム概要"}</h2>
      <p className="mt-3">{content.overview}</p>
      {questions ? (
        <>
          <h2 className="mt-5 text-xl font-bold">ひとりでCPUと遊ぶ</h2>
          <p className="mt-3">
            アプリのインストールやユーザー登録なしで練習できます。練習対局は記録されません。
          </p>
          <ol className="mt-3 list-decimal space-y-2 pl-5">
            <li>ロビー上部の「CPUと遊ぶ」を押します。</li>
            <li>{`${hasModes ? "シングルスかダブルスを選び、" : ""}CPUレベルを選びます。`}</li>
            <li>{`「対局を始める」を押すと、CPU${capacity - 1}人との練習対局が始まります。`}</li>
          </ol>
          <h2 className="mt-5 text-xl font-bold">
            {inviteTwoPlayers ? `二人用の${name}をWebで遊ぶには` : `${friend}とオンラインで遊ぶ`}
          </h2>
          <ol className="mt-3 list-decimal space-y-2 pl-5">
            <li>ロビー上部の「公開ルームを作る」から部屋を作成します。</li>
            <li>
              {inviteTwoPlayers
                ? "部屋の招待URLを友達に送り、友達がWebブラウザで開いて参加します。"
                : `部屋の招待URLを${friend}へ共有し、それぞれの端末から参加してもらいます。`}
            </li>
            {!inviteTwoPlayers && (
              <li>{`人数が足りなければ、ホストがCPUを追加して、人間とCPUで${capacity}席を埋めます。`}</li>
            )}
            <li>人間全員が「準備完了」にし、ホストが「対局開始」を押します。</li>
          </ol>
          <p className="mt-3">
            招待URLを共有した部屋も公開ルーム一覧に掲載され、他の人が参加・観戦できます。全員が準備完了になっても、自動では始まりません。
            {inviteTwoPlayers && "公開ルームでひとりで遊ぶ場合は、ホストがCPUを追加できます。"}
          </p>
        </>
      ) : (
        <>
          <h2 className="mt-5 text-xl font-bold">遊び始め方</h2>
          <p className="mt-3">
            {`「CPUと遊ぶ」で${hasModes ? "シングルスかダブルスと" : ""}CPUレベルを選び、「対局を始める」を押すと練習対局が始まります。ユーザー登録は不要です。練習対局は記録されません。`}
          </p>
          <p className="mt-3">
            友人と遊ぶときは「公開ルームを作る」から招待URLを共有してください。公開ルーム一覧からも参加できます。人間とCPUで
            {capacity}
            席を埋め、人間全員が準備完了になったらホストが開始します。公開ルームの観戦もできます。
          </p>
        </>
      )}
      <h2 className="mt-5 text-xl font-bold">
        {questions ? "TetraBoardの主要ルール" : "主要ルール"}
      </h2>
      {content.rules.map((rule) => (
        <p key={rule} className="mt-3">
          {rule}
        </p>
      ))}
      {questions ? (
        <>
          <h2 className="mt-5 text-xl font-bold">よくある質問</h2>
          {questions.map(({ question, answer }) => (
            <div key={question} className="mt-4">
              <h3 className="text-base font-bold">{question}</h3>
              <p className="mt-2">{answer}</p>
            </div>
          ))}
          <a
            href="/how-to-play"
            className="mt-5 inline-flex min-h-11 items-center font-bold text-brand underline"
          >
            詳しい遊び方を見る
          </a>
        </>
      ) : null}
      {game === "four-shogi" ? (
        <p className="mt-3 flex flex-wrap gap-x-4 gap-y-2 font-bold text-brand underline">
          {fourShogiLinks.map(({ path, label }) =>
            inRouter ? (
              <Link key={path} to={path} state={{ scrollToTop: true }}>
                {label}
              </Link>
            ) : (
              <a key={path} href={path}>
                {label}
              </a>
            ),
          )}
        </p>
      ) : (
        <p className="mt-3 text-muted">詳しいルールはロビー上部の「遊び方」で確認できます。</p>
      )}
    </section>
  );
}
