import { expect, test } from "bun:test";
import { MemoryRouter } from "react-router";
import { fourGomokuMatchDetailSchema, gomokuMatchDetailSchema } from "@tetraboard/protocol";
import fourArchive from "../../../test-fixtures/matches/four-gomoku-singles-ranked.json";
import twoArchive from "../../../test-fixtures/matches/gomoku-on-five.json";
import { accountRequestGeneration } from "../src/features/account/accountRequestScope";
import { AccountContext } from "../src/features/account/useAccount";
import FourGomokuMatchReplayView from "../src/features/room/FourGomokuMatchReplayView";
import GomokuMatchReplayView from "../src/features/room/GomokuMatchReplayView";
import { BoardAppearanceProvider } from "../src/shared/BoardAppearanceProvider";
import { appearanceSettingsKey } from "../src/shared/boardAppearanceSettings";
import { profile } from "../test/fixtures/account";
import { playerIds } from "../test/fixtures/rooms";
import { act, flush, render, requests } from "./harness";

const two = gomokuMatchDetailSchema.parse({
  ...twoArchive.detail,
  selfPlayerId: twoArchive.detail.participants[0].id,
});
const four = fourGomokuMatchDetailSchema.parse({
  ...fourArchive.detail,
  selfPlayerId: fourArchive.detail.participants[0].id,
});

test.each(["gomoku", "four-gomoku"] as const)(
  "%s の保存棋譜は本人確認後に盤と石の選択を共通の保存欄へ反映する",
  async (game) => {
    const isTwoPlayer = game === "gomoku";
    const match = isTwoPlayer ? two : four;
    const viewerRef = "gomoku-appearance-session";
    const user = { ...profile, profileId: playerIds[isTwoPlayer ? 0 : 1] };
    const key = appearanceSettingsKey(user.profileId);
    localStorage.setItem(key, '{"shogi":"futamoji","gomoku":"celadon"}');

    const view = render(
      <MemoryRouter initialEntries={[`/account/matches/${match.id}`]}>
        <AccountContext.Provider
          value={{
            user,
            generation: accountRequestGeneration(),
            sessionViewerRef: viewerRef,
            loading: false,
            error: null,
            refresh: async () => {},
            update: () => {},
            isConfirmedSession: (candidate) => candidate === user,
          }}
        >
          <BoardAppearanceProvider game={game} page={match.id}>
            {isTwoPlayer ? (
              <GomokuMatchReplayView match={two} />
            ) : (
              <FourGomokuMatchReplayView match={four} />
            )}
          </BoardAppearanceProvider>
        </AccountContext.Provider>
      </MemoryRouter>,
    );
    const face = () => view.querySelector('[aria-label$="の盤面"] svg rect')?.getAttribute("fill");
    const radios = () => [...document.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
    expect(face()).toBeUndefined();
    expect(view.textContent).toContain("盤面を読み込んでいます…");
    act(() => view.querySelector<HTMLButtonElement>('[aria-label="表示・サウンド設定"]')!.click());
    await act(async () => {
      await import("../src/shared/BoardAppearanceVerification");
    });
    expect(radios()).toHaveLength(0);
    const reads = requests.filter(({ url }) => url === "/api/account/supporter");
    expect(reads).toHaveLength(1);

    await act(async () => {
      reads[0].respond({
        active: true,
        until: new Date(Date.now() + 60_000).toISOString(),
        cancelAtPeriodEnd: false,
        firstPaidAt: null,
        viewerRef,
      });
      await import("../src/shared/ui/BoardAppearanceChoiceGroups");
    });
    await flush();
    expect(face()).toBe("#c7ded1");
    expect(radios().map((radio) => radio.value)).toEqual(["classic", "celadon", "indigo"]);
    expect(radios()[1].checked).toBe(true);

    act(() => radios()[2].click());
    expect(face()).toBe("#20364c");
    expect(localStorage.getItem(key)).toBe('{"shogi":"futamoji","gomoku":"indigo"}');
  },
);
