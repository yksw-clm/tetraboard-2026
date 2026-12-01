import {
  boardPostResultSchema,
  boardReplyResultSchema,
  type BoardAttachment,
  type BoardPost,
  type BoardReply,
} from "@tetraboard/protocol/board";
import { boardPostPath } from "@tetraboard/protocol/board-presentation";
import { defaultGameId, gameCatalog, isGameId, type GameId } from "@tetraboard/protocol/games";
import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  Link,
  Navigate,
  useLocation,
  useNavigate,
  useNavigationType,
  useParams,
} from "react-router";
import { updatePageMetadata } from "../../seo/pageMetadata";
import { lastLobbyGame } from "../../shared/lastLobbyGame";
import { allBoardPath, isAllBoardPath, matchedBoardPostNumber } from "../../shared/siteNavigation";
import { AppButton, AppButtonLink } from "../../shared/ui/AppButton";
import { AppHeader } from "../../shared/ui/AppHeader";
import { AppPageLoading, AppPageState } from "../../shared/ui/AppPageState";
import { appThemeClasses, gameThemes } from "../../shared/ui/appTheme";
import { appPageWidthClasses } from "../../shared/ui/pageLayout";
import { accountRequestGeneration, isCurrentAccountRequest } from "../account/accountRequestScope";
import { useAccount } from "../account/useAccount";
import { HowToPlayDialog } from "../lobby/HowToPlayDialog";
import { MobileLobbyHeader } from "../lobby/MobileLobbyHeader";
import { useMobileLobbyTournaments } from "../tournaments/useMobileLobbyTournaments";
import { useMobileLobby } from "../lobby/useMobileLobby";
import { useRegistrationRestore } from "../account/useRegistrationRestore";
import { boardTimelineReturnPath, readBoardAttachmentSearch } from "./boardAttachmentSearch";
import { boardLinkClasses } from "./BoardBody";
import { BoardComposer } from "./BoardComposer";
import { BoardEntry, type BoardDetailLink } from "./BoardEntry";
import {
  applyTimelineDeletions,
  isStaleTimelineAttachment,
  openTimelineDraft,
  readTimelineVisit,
  rememberTimelineDraft,
  rememberTimelineVisit,
  syncTimelineVisit,
  timelineVisitState,
  trackTimelineRemoval,
  updateTimelineVisitData,
  useTimelineDeletions,
  type BoardPostRemoval,
} from "./boardTimelineVisit";
import { BoardMediaContext, createBoardMedia, refreshBoardMedia } from "./boardMedia";
import {
  boardLoadError,
  boardMissing,
  boardPostApiPath,
  BoardRequestError,
  boardEntriesRequest,
  boardTimelinePath,
  readDetail,
  readDetailOrMissing,
  readReplies,
  readTimeline,
} from "./boardApi";
import { boardPageMetadata } from "./boardPageMetadata";
import { canStartBoardWrite, useViewerKey } from "./boardViewer";
import { useBoardData } from "./useBoardData";

function BoardLayout({
  game,
  media,
  children,
}: {
  game: GameId | null;
  media: ReturnType<typeof createBoardMedia>;
  children: ReactNode;
}) {
  const theme = game ? gameThemes[game] : "default";
  return (
    <div className="app-theme flex min-h-dvh flex-col text-ink">
      <AppHeader homeTo="/" homeLabel="総合ロビーへ" theme={theme} />
      <div className={`lobby-background text-ink flex-1 ${appThemeClasses[theme]}`}>
        <main className={`${appPageWidthClasses} py-8 [@media(max-width:767px)]:py-3`}>
          <BoardMediaContext.Provider value={media}>
            <div className="mx-auto grid min-w-0 max-w-3xl gap-5 [@media(max-width:767px)]:gap-2.5">
              {children}
            </div>
          </BoardMediaContext.Provider>
        </main>
      </div>
    </div>
  );
}

function Retry({
  action,
  pending,
  disabled,
  postNumber,
}: {
  action: () => void;
  pending: boolean;
  disabled: boolean;
  postNumber?: number;
}) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-3">
      <p role="alert">{boardLoadError}</p>
      <AppButton
        appearance="secondary"
        isPending={pending}
        isDisabled={disabled}
        onPress={action}
        aria-label={postNumber === undefined ? undefined : `投稿 ${postNumber} の取得を再試行`}
      >
        再試行
      </AppButton>
    </div>
  );
}

function Missing({ message = boardMissing }: { message?: string }) {
  return (
    <AppPageState>
      <p role="alert">{message}</p>
      <AppButtonLink to="/">総合ロビーへ</AppButtonLink>
    </AppPageState>
  );
}

function appendDistinct<T extends { id: string }>(current: T[], next: T[]) {
  const seen = new Set(current.map(({ id }) => id));
  return [
    ...current,
    ...next.filter(({ id }) => {
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    }),
  ];
}

function mergeReplies(current: BoardReply[], next: BoardReply[]) {
  return appendDistinct(current, next).sort(
    (a, b) => a.postedAtMs - b.postedAtMs || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

function likePost(post: BoardPost, id: string, like: Pick<BoardReply, "liked" | "likeCount">) {
  return post.id === id && post.status === "published" ? { ...post, ...like } : post;
}

async function readTimelinePage(game: GameId | null, signal: AbortSignal, before?: string) {
  const page = await readTimeline(game, signal, before);
  signal.throwIfAborted();
  for (const post of page.posts) {
    if (post.status === "deleted") syncTimelineVisit(undefined, post.publicNumber, post);
  }
  return page;
}

export function BoardTimelinePage() {
  const { gameId } = useParams();
  const { loading, user } = useAccount();
  const viewer = useViewerKey();
  const mobile = useMobileLobby();
  const { pathname, state } = useLocation();
  const [accountChecked, setAccountChecked] = useState(!loading);
  if (!accountChecked && !loading) setAccountChecked(true);
  const game = isGameId(gameId) ? gameId : null;
  if (!game && !isAllBoardPath(pathname)) return <Missing message="掲示板が見つかりません。" />;
  if (
    !accountChecked &&
    loading &&
    !user &&
    (!game || mobile || state?.registrationReturn || state?.boardDraftAttachment)
  ) {
    return (
      <AppPageLoading
        message="掲示板を読み込んでいます…"
        theme={game ? gameThemes[game] : undefined}
      />
    );
  }
  const scope = `${game ?? "all"}:${viewer}`;
  return <BoardTimeline key={scope} game={game} scope={scope} mobile={mobile} />;
}

function BoardTimeline({
  game,
  scope,
  mobile,
}: {
  game: GameId | null;
  scope: string;
  mobile: boolean;
}) {
  const { loading: checkingSession, error: sessionError } = useAccount();
  const restoreDraft = !checkingSession && !sessionError;
  const catalog = game ? gameCatalog[game] : null;
  const mobileTournaments = useMobileLobbyTournaments(game ?? defaultGameId, !!game && mobile);
  const path = game ? boardTimelinePath(game) : allBoardPath;
  const location = useLocation();
  const navigationType = useNavigationType();
  const navigate = useNavigate();
  const latestLocation = useRef(location);
  const [media, setMedia] = useState(createBoardMedia);
  const [rulesOpen, setRulesOpen] = useState(false);
  const restored = useRegistrationRestore();
  const restoredDraft = restored?.boardDraft?.kind === "post" ? restored.boardDraft : undefined;
  const [visit] = useState(() =>
    (mobile || !game) && !restoredDraft
      ? ((navigationType === "POP" ? readTimelineVisit(scope, location.key) : undefined) ??
        readTimelineVisit(scope, location.state?.restoreBoardTimeline))
      : undefined,
  );
  const [draft] = useState(
    () =>
      visit?.draft ??
      openTimelineDraft(
        scope,
        location.key,
        game ?? restoredDraft?.game ?? lastLobbyGame.getSnapshot(),
        mobile && (location.state?.lobbyTabNavigation === true || Boolean(visit)),
        restoredDraft?.text,
        restoredDraft?.attachment,
      ),
  );
  const [removalVisit, setRemovalVisit] = useState(visit);
  const deletions = useTimelineDeletions(removalVisit);
  const [postingGame, setPostingGame] = useState(draft.game);
  const [allBoardAttachment, setAllBoardAttachment] = useState(draft.attachment);

  const search = new URLSearchParams(location.search);
  const attachmentOwner = game ? location.state?.boardDraftAttachment : undefined;
  const staleAttachment = isStaleTimelineAttachment(attachmentOwner, scope);
  const explicitAttachment = search.has("match") || search.has("position");
  const urlAttachment = game && !staleAttachment ? readBoardAttachmentSearch(search) : null;
  const [initialEntry] = useState(() => ({
    key: location.key,
    attachment: game && mobile && !explicitAttachment && !restored ? draft.attachment : null,
  }));
  const resumeAttachment = initialEntry.key === location.key ? initialEntry.attachment : null;
  const attachment = game ? (urlAttachment ?? resumeAttachment) : allBoardAttachment;
  const returnTo = game ? boardTimelineReturnPath(path, attachment) : path;
  const readFirst = useCallback((signal: AbortSignal) => readTimelinePage(game, signal), [game]);
  const [initialData] = useState(() => visit?.data);
  const board = useBoardData(readFirst, initialData);
  const { data, pending, failure } = board;
  const busy = pending !== null;
  const posts = data && applyTimelineDeletions(data.posts, deletions);

  useLayoutEffect(() => {
    latestLocation.current = location;
    if (!game || (!staleAttachment && !resumeAttachment)) return;
    const query = new URLSearchParams(location.search);
    let state = location.state;
    if (restoreDraft && resumeAttachment && !explicitAttachment) {
      query.set("match", resumeAttachment.matchId);
      query.set("position", String(resumeAttachment.position));
      state = { ...state, boardDraftAttachment: draft.owner() };
    } else if (staleAttachment) {
      query.delete("match");
      query.delete("position");
      const { boardDraftAttachment: _previous, ...remainingState } = state;
      state = remainingState;
    } else return;
    void navigate(
      { pathname: location.pathname, search: query.toString(), hash: location.hash },
      { replace: true, state, preventScrollReset: true },
    );
  }, [
    draft,
    explicitAttachment,
    game,
    location,
    navigate,
    restoreDraft,
    resumeAttachment,
    staleAttachment,
  ]);

  const restoredScroll = useRef(false);
  useLayoutEffect(() => {
    if (visit && restoreDraft && !restoredScroll.current) {
      restoredScroll.current = true;
      window.scrollTo(0, visit.scrollY);
    }
  }, [restoreDraft, visit]);

  useLayoutEffect(() => {
    if (!game && data && removalVisit) updateTimelineVisitData(scope, removalVisit.entryKey, data);
  }, [data, game, removalVisit, scope]);

  function refresh() {
    void board.refresh(true, () => setMedia(refreshBoardMedia(media)));
  }

  function saveDraft() {
    rememberTimelineDraft(draft, attachment, latestLocation.current.key);
  }

  function saveVisit() {
    if (game) saveDraft();
    if (data)
      return rememberTimelineVisit(
        scope,
        location,
        data,
        attachmentOwner,
        game ? undefined : draft,
        removalVisit,
      );
  }

  function changeAttachment(value: BoardAttachment | null) {
    const current = latestLocation.current;
    if (!game) {
      draft.updateAttachment(value, current.key);
      setAllBoardAttachment(value);
      return;
    }
    const search = new URLSearchParams(current.search);
    const { boardDraftAttachment: _previous, ...state } = current.state ?? {};
    if (value) {
      search.set("match", value.matchId);
      search.set("position", String(value.position));
    } else {
      const saved = readBoardAttachmentSearch(search);
      if (saved?.matchId !== attachment?.matchId || saved?.position !== attachment?.position)
        return;
      search.delete("match");
      search.delete("position");
    }
    if (mobile) rememberTimelineDraft(draft, value, current.key);
    void navigate(
      { pathname: current.pathname, search: search.toString(), hash: current.hash },
      {
        replace: true,
        state: value ? { ...state, boardDraftAttachment: draft.owner() } : state,
        preventScrollReset: true,
      },
    );
  }

  const detailLink: BoardDetailLink | undefined =
    (mobile || !game) && data
      ? {
          state: { boardTimelineEntry: location.key, boardTimelineGame: game, scrollToTop: true },
          onClick(event) {
            if (
              event.defaultPrevented ||
              event.button !== 0 ||
              event.metaKey ||
              event.ctrlKey ||
              event.altKey ||
              event.shiftKey
            )
              return;
            saveVisit();
          },
        }
      : undefined;

  const more = (retry = false) => {
    const before = data?.nextCursor;
    if (!before) return;
    void board.more(async (signal) => {
      const next = await readTimelinePage(game, signal, before);
      return (current) => ({ ...next, posts: appendDistinct(current.posts, next.posts) });
    }, retry);
  };

  function syncRemovedPost(_id: string, _signal: AbortSignal, removal?: BoardPostRemoval) {
    if (!removal) return;
    const current = saveVisit();
    if (!current) return;
    trackTimelineRemoval(removal, current);
    setRemovalVisit(current);
  }

  if (game && !mobile && !data && pending === "initial") {
    return <AppPageLoading message="掲示板を読み込んでいます…" theme={gameThemes[game]} />;
  }

  return (
    <BoardLayout game={game} media={media}>
      {game && mobile ? (
        <>
          <MobileLobbyHeader
            game={game}
            selected="posts"
            tournaments={mobileTournaments}
            onRules={() => setRulesOpen(true)}
            onLeave={saveDraft}
            onTournamentLeave={saveVisit}
          />
          {rulesOpen && <HowToPlayDialog game={game} onClose={() => setRulesOpen(false)} />}
          {pending === "initial" && <p role="status">掲示板を読み込んでいます…</p>}
        </>
      ) : catalog ? (
        <div className="grid gap-2">
          <Link to={catalog.lobbyPath} className={boardLinkClasses}>
            {catalog.name}のロビーへ
          </Link>
          <h1 className="text-2xl font-bold">{catalog.name}の掲示板</h1>
        </div>
      ) : (
        <h1 className="text-2xl font-bold [@media(max-width:767px)]:text-xl">全ゲームの掲示板</h1>
      )}
      {!game && pending === "initial" && <p role="status">掲示板を読み込んでいます…</p>}
      {data && (
        <>
          <BoardComposer
            posting={data}
            returnTo={returnTo}
            initialText={draft.text}
            submission={draft}
            onTextChange={(text) => {
              draft.changeText(text);
              if (game && mobile && text) saveDraft();
            }}
            attachmentEditor={{
              game: postingGame,
              value: attachment,
              onChange: changeAttachment,
              onGameChange: game
                ? undefined
                : (next) => {
                    draft.changeGame(next);
                    setPostingGame(next);
                  },
            }}
            placeholder={`${gameCatalog[postingGame].name}について投稿する`}
            busy={busy}
            write={board.write}
            onSubmit={async (input, signal) => {
              const response = await boardEntriesRequest(
                boardTimelinePath(postingGame),
                {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify(input),
                  signal,
                },
                "投稿を送信できませんでした。",
              );
              const { post, availableAtMs } = boardPostResultSchema.parse(await response.json());
              draft.finish(input.requestId);
              signal.throwIfAborted();
              const exists = post && data.posts.some(({ id }) => id === post.id);
              const first = data.posts[0];
              if (!post || (!exists && first && post.postedAtMs < first.postedAtMs)) {
                await board.replace(signal);
                return;
              }
              board.change((current) => ({
                ...current,
                availableAtMs,
                serverTimeMs: Math.max(current.serverTimeMs, post.postedAtMs),
                posts: exists
                  ? current.posts.map((item) => (item.id === post.id ? post : item))
                  : [post, ...current.posts].sort(
                      (a, b) =>
                        b.postedAtMs - a.postedAtMs || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
                    ),
              }));
            }}
          />
          {!posts?.some(
            (post) =>
              post.status === "published" || post.replyCount > 0 || deletions.get(post.id)?.check,
          ) && <p className="text-muted">まだ投稿はありません。</p>}
          <div className="grid gap-3 [@media(max-width:767px)]:gap-2">
            {posts?.map((post) => {
              const check = deletions.get(post.id)?.check;
              if (check?.failed)
                return (
                  <Retry
                    key={post.id}
                    action={() => void check.removal.read()}
                    pending={false}
                    disabled={busy}
                    postNumber={post.publicNumber}
                  />
                );
              if (post.status === "deleted" && post.replyCount === 0) return null;
              return (
                <BoardEntry
                  key={post.id}
                  item={post}
                  game={post.gameId}
                  showGame={!game}
                  timeline
                  detailLink={detailLink}
                  serverTimeMs={data.serverTimeMs}
                  busy={busy || checkingSession}
                  write={board.write}
                  onLike={(id, like) =>
                    board.change((current) => ({
                      ...current,
                      posts: current.posts.map((post) => likePost(post, id, like)),
                    }))
                  }
                  onRemove={syncRemovedPost}
                />
              );
            })}
          </div>
          {data.nextCursor && (
            <AppButton
              appearance="secondary"
              className="justify-self-center"
              isPending={pending === "more"}
              isDisabled={busy}
              onPress={() => more()}
            >
              もっと見る
            </AppButton>
          )}
        </>
      )}
      {failure && (
        <Retry
          action={() => (failure.source === "more" ? more(true) : refresh())}
          pending={pending === "retry"}
          disabled={busy}
        />
      )}
    </BoardLayout>
  );
}

export function BoardDetailPage() {
  const { pathname, search, hash, state } = useLocation();
  const { id } = useParams();
  const number = matchedBoardPostNumber(pathname, id);
  const viewer = useViewerKey();
  if (number === null) return <Missing />;
  const path = boardPostPath(number);
  if (pathname.replace(/\/$/, "") !== path)
    return <Navigate to={{ pathname: path, search, hash }} state={state} replace />;
  return <BoardDetail key={`${number}:${viewer}`} number={number} viewer={viewer} />;
}

type DetailPage = Awaited<ReturnType<typeof readDetail>>;
type DetailData = DetailPage & { firstPage: DetailPage; removal?: BoardPostRemoval };

function BoardDetail({ number, viewer }: { number: number; viewer: string }) {
  const account = useAccount();
  const checkingSession = account.loading;
  const navigate = useNavigate();
  const removalView = useRef<AbortSignal | undefined>(undefined);
  useLayoutEffect(() => {
    const controller = new AbortController();
    removalView.current = controller.signal;
    return () => controller.abort();
  }, []);
  const [media] = useState(createBoardMedia);
  const { pathname, state } = useLocation();
  const path = boardPostPath(number);
  const restored = useRegistrationRestore();
  const sourceGame: unknown = state?.boardTimelineGame;
  const sourceEntry: unknown = state?.boardTimelineEntry;
  const timelineVisit =
    sourceGame === null || isGameId(sourceGame)
      ? readTimelineVisit(`${sourceGame ?? "all"}:${viewer}`, sourceEntry)
      : undefined;
  const readFirst = useCallback(
    async (signal: AbortSignal): Promise<DetailData> => {
      try {
        const firstPage = await readDetail(number, signal);
        signal.throwIfAborted();
        if (
          firstPage.post.status === "deleted" ||
          sourceGame === null ||
          firstPage.post.gameId === sourceGame
        )
          syncTimelineVisit(timelineVisit, number, firstPage.post);
        return { ...firstPage, firstPage };
      } catch (error) {
        if (!signal.aborted && error instanceof BoardRequestError && error.status === 404)
          syncTimelineVisit(timelineVisit, number, null);
        throw error;
      }
    },
    [number, sourceGame, timelineVisit],
  );
  const board = useBoardData(readFirst);
  const { data, pending, failure } = board;
  const busy = pending !== null;
  const confirmedRemoval = data?.removal;
  // head には詳細 API が返した最初のページを使います。
  const metadata =
    confirmedRemoval || failure?.notFound
      ? null
      : !failure || failure.source === "more"
        ? data?.firstPage
        : undefined;
  useLayoutEffect(() => {
    if (pathname.replace(/\/$/, "") !== path) return;
    const page = metadata ? boardPageMetadata(metadata) : metadata;
    updatePageMetadata(pathname, undefined, undefined, undefined, undefined, page);
  }, [pathname, path, metadata]);
  // 同期に失敗した場合も、再試行で除外する返信 ID を保持します。
  const removedReplies = useRef(new Set<string>());

  const more = (retry = false) => {
    if (!data?.nextCursor) return;
    const { nextCursor, post } = data;
    void board.more(async (signal) => {
      try {
        const next = await readReplies(post.id, signal, nextCursor);
        return (current) => ({
          ...current,
          nextCursor: next.nextCursor,
          replies: mergeReplies(current.replies, next.replies),
        });
      } catch (error) {
        if (!signal.aborted && error instanceof BoardRequestError && error.status === 404)
          syncTimelineVisit(timelineVisit, number, null);
        throw error;
      }
    }, retry);
  };

  async function syncDetail(
    signal: AbortSignal,
    change: { removedId?: string; reply?: BoardReply | null; removal?: BoardPostRemoval } = {},
  ) {
    if (!data) return;
    const { removedId, reply, removal } = change;
    const viewSignal = removalView.current;
    const generation = accountRequestGeneration();
    if (removedId && removedId !== data.post.id) removedReplies.current.add(removedId);
    if (removal) {
      if (viewSignal?.aborted) return;
      const hidden: DetailPage = {
        ...data.firstPage,
        post: removal.hidden,
        indexable: false,
        replies: [],
        nextCursor: null,
      };
      board.change(() => ({ ...hidden, firstPage: hidden, removal }));
      if (!canStartBoardWrite(account)) {
        board.syncFailed();
        return;
      }
    }
    try {
      const next = removal ? await removal.read() : await readDetailOrMissing(number, signal);
      if (viewSignal?.aborted) return;
      signal.throwIfAborted();
      const reconcileDeleted =
        removal || data.post.status === "deleted" || next?.post.status === "deleted";
      if (
        next === undefined ||
        (reconcileDeleted &&
          (!isCurrentAccountRequest(generation) ||
            !canStartBoardWrite(account) ||
            (next &&
              (next.post.status !== "deleted" ||
                next.post.id !== data.post.id ||
                next.post.publicNumber !== number))))
      ) {
        board.syncFailed();
        return;
      }
      if (!next) {
        updatePageMetadata(pathname, undefined, undefined, undefined, undefined, null);
        const timeline = boardTimelinePath(data.post.gameId);
        const visit = data.post.gameId === sourceGame ? timelineVisit : undefined;
        if (!removal) syncTimelineVisit(timelineVisit, number, null);
        void navigate(visit?.to ?? timeline, {
          replace: true,
          state: visit ? timelineVisitState(visit) : undefined,
        });
        return;
      }
      if (
        !removal &&
        (next.post.status === "deleted" || sourceGame === null || next.post.gameId === sourceGame)
      )
        syncTimelineVisit(timelineVisit, number, next.post);
      const removed = removedReplies.current;
      removedReplies.current = new Set();
      // 親の削除後は、今回の公開返信とカーソルで詳細全体を置き換えます。
      if (next.post.status === "deleted") board.change(() => ({ ...next, firstPage: next }));
      else
        board.change((current) => ({
          ...next,
          firstPage: next,
          nextCursor: current.nextCursor,
          replies: mergeReplies(
            next.replies,
            reply ? [...current.replies, reply] : current.replies,
          ).filter(({ id }) => !removed.has(id)),
        }));
      board.clearSyncFailure();
    } catch {
      if (signal.reason?.name === "AbortError" || (removal && viewSignal?.aborted)) return;
      if (reply) {
        board.change((current) => ({
          ...current,
          replies: mergeReplies(current.replies, [reply]),
        }));
      }
      board.syncFailed();
    }
  }

  function retryRead() {
    if (confirmedRemoval && account.error) {
      void account.refresh("board-retry");
      return;
    }
    if (failure?.source === "sync")
      void board.retrySync((signal) => syncDetail(signal, { removal: confirmedRemoval }));
    else if (failure?.source === "more") more(true);
    else void board.refresh(true);
  }

  const retry = (
    <Retry
      action={retryRead}
      pending={pending === "retry"}
      disabled={busy || (!!confirmedRemoval && checkingSession)}
    />
  );

  if (failure?.notFound) return <Missing />;
  if (!data) {
    if (!failure) return <AppPageLoading message="投稿を読み込んでいます…" />;
    return (
      <AppPageState>
        {retry}
        <AppButtonLink to="/">総合ロビーへ</AppButtonLink>
      </AppPageState>
    );
  }

  const { post, replies } = data;
  const hasReplies = post.replyCount > 0;
  const game = post.gameId;
  const timeline = boardTimelinePath(game);
  const catalog = gameCatalog[game];
  const visit = game === sourceGame ? timelineVisit : undefined;

  function updateLike(likedId: string, like: Pick<BoardReply, "liked" | "likeCount">) {
    if (post.id === likedId)
      syncTimelineVisit(timelineVisit, number, likePost(post, likedId, like));
    board.change((current) => ({
      ...current,
      post: likePost(current.post, likedId, like),
      replies: current.replies.map((reply) =>
        reply.id === likedId ? { ...reply, ...like } : reply,
      ),
    }));
  }

  const actions = {
    busy: busy || checkingSession,
    write: board.write,
    onLike: updateLike,
    removalDetail: "number" as const,
    onRemove: (removedId: string, signal: AbortSignal, removal?: BoardPostRemoval) =>
      syncDetail(signal, { removedId, removal }),
  };
  return (
    <BoardLayout game={game} media={media}>
      <nav aria-label="掲示板の移動" className="flex flex-wrap gap-x-4 gap-y-2">
        <Link to={catalog.lobbyPath} className={boardLinkClasses}>
          {catalog.name}のロビーへ
        </Link>
      </nav>
      <div className="flex items-center gap-2">
        <AppButtonLink
          to={visit?.to ?? timeline}
          state={visit ? timelineVisitState(visit) : { scrollToTop: true }}
          aria-label={`${catalog.name}の掲示板へ`}
          appearance="quiet"
          size="compact"
          className="min-h-11 min-w-11 p-0"
        >
          <svg
            aria-hidden="true"
            className="size-5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M19 12H5m7-7-7 7 7 7" />
          </svg>
        </AppButtonLink>
        <h1 className="text-2xl font-bold [@media(max-width:767px)]:text-xl">投稿の詳細</h1>
      </div>
      {confirmedRemoval ? (
        failure ? (
          retry
        ) : (
          <p role="status">投稿を読み込んでいます…</p>
        )
      ) : (
        <>
          <div className="grid min-w-0 gap-3 [@media(max-width:767px)]:gap-2">
            <BoardEntry item={post} game={game} serverTimeMs={data.serverTimeMs} {...actions} />
            {(hasReplies || replies.length > 0) && (
              <section
                aria-labelledby={hasReplies ? "board-replies-heading" : undefined}
                aria-label={hasReplies ? undefined : "返信"}
                className="grid min-w-0 gap-2"
              >
                {hasReplies && (
                  <h2 id="board-replies-heading" className="text-sm font-bold">
                    返信 {post.replyCount} 件
                  </h2>
                )}
                <div
                  className={`grid min-w-0 gap-2 ${hasReplies ? "ml-3 border-l-2 border-solid border-line pl-3" : ""}`}
                >
                  {replies.map((reply) => (
                    <BoardEntry
                      item={reply}
                      game={game}
                      key={reply.id}
                      serverTimeMs={data.serverTimeMs}
                      {...actions}
                    />
                  ))}
                </div>
              </section>
            )}
          </div>
          {data.nextCursor && (
            <AppButton
              appearance="secondary"
              className="justify-self-center"
              isPending={pending === "more"}
              isDisabled={busy}
              onPress={() => more()}
            >
              もっと見る
            </AppButton>
          )}
          {failure && retry}
          {post.status === "deleted" ? (
            <p className="text-sm text-muted">削除された投稿には返信できません。</p>
          ) : (
            <BoardComposer
              posting={data}
              returnTo={path}
              initialText={restored?.path === path ? restored.boardDraft?.text : undefined}
              placeholder="返信を書く"
              reply
              busy={busy}
              write={board.write}
              onSubmit={async (input, signal) => {
                const response = await boardEntriesRequest(
                  `${boardPostApiPath(post.id)}/replies`,
                  {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(input),
                    signal,
                  },
                  "返信を送信できませんでした。",
                );
                const { reply } = boardReplyResultSchema.parse(await response.json());
                signal.throwIfAborted();
                await syncDetail(signal, { reply });
              }}
            />
          )}
        </>
      )}
    </BoardLayout>
  );
}
