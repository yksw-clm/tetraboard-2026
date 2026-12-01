import { getPlayerTournamentWinsContract as contract } from "@tetraboard/protocol";
import { tournamentDetailPath } from "@tetraboard/protocol/tournament-pages";
import { useLayoutEffect, useRef, useState } from "react";
import { AppButton, AppButtonLink } from "../../shared/ui/AppButton";
import { AppDialog } from "../../shared/ui/AppDialog";
import { usePublicPlayerRequest } from "./usePublicPlayerRequest";

type HistoryItem = ReturnType<typeof contract.historyResponse.parse>["items"][number];
const dateFormatter = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "long",
  day: "numeric",
});

export function TournamentChampionTitle({
  profileId,
  visible = true,
  onUnavailable,
}: {
  profileId: string;
  visible?: boolean;
  onUnavailable: () => void;
}) {
  const url = `/api${contract.path.replace(":profileId", profileId)}`;
  const count = usePublicPlayerRequest(url, contract.countResponse, onUnavailable);
  const [open, setOpen] = useState(false);
  const [historyUnavailable, setHistoryUnavailable] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  if (!visible && open) setOpen(false);
  if (!visible) return null;

  if (
    historyUnavailable ||
    count.result.status === "error" ||
    (count.result.status === "ready" && count.result.data.profileId !== profileId)
  )
    return (
      <div className="flex flex-wrap items-center gap-2">
        <p role="alert" className="m-0 text-sm text-danger">
          大会の優勝歴を取得できませんでした。
        </p>
        <AppButton
          aria-label="大会の優勝歴を再試行"
          appearance="secondary"
          size="compact"
          onPress={() => {
            setHistoryUnavailable(false);
            count.retry();
          }}
        >
          再試行
        </AppButton>
      </div>
    );
  if (count.result.status !== "ready" || !count.result.data.count) return null;
  const wins = count.result.data.count;
  return (
    <>
      <AppButton
        ref={trigger}
        appearance="secondary"
        size="compact"
        className="min-h-11 self-start"
        aria-label={`大会優勝 ${wins}回`}
        aria-haspopup="dialog"
        onPress={() => setOpen(true)}
      >
        <span aria-hidden="true">🏆</span> 大会優勝{wins > 1 ? ` ×${wins}` : ""}
      </AppButton>
      {open && (
        <TournamentWinHistory
          profileId={profileId}
          url={url}
          onClose={() => {
            setOpen(false);
            requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
          }}
          onUnavailable={() => {
            setHistoryUnavailable(true);
            setOpen(false);
            onUnavailable();
          }}
        />
      )}
    </>
  );
}

function TournamentWinHistory({
  profileId,
  url,
  onClose,
  onUnavailable,
}: {
  profileId: string;
  url: string;
  onClose: () => void;
  onUnavailable: () => void;
}) {
  const [cursor, setCursor] = useState<number | null>(null);
  const [previous, setPrevious] = useState<HistoryItem[]>([]);
  const [actionStarted, setActionStarted] = useState(false);
  const pageAction = useRef<HTMLButtonElement>(null);
  const continuation = useRef<HTMLAnchorElement>(null);
  const emptyState = useRef<HTMLParagraphElement>(null);
  const { result, retry } = usePublicPlayerRequest(
    `${url}?view=history${cursor === null ? "" : `&cursor=${cursor}`}`,
    contract.historyResponse,
    onUnavailable,
  );
  const page =
    result.status === "ready" && result.data.profileId === profileId ? result.data : null;
  const loading = result.status === "loading";
  const items = page ? [...previous, ...page.items] : previous;
  const continuationId = (page?.items[0] ?? previous.at(-1))?.id;
  useLayoutEffect(() => {
    if (!page || !actionStarted) return;
    const active = document.activeElement;
    // 最終ページで操作ボタンが消えた場合も、履歴の続きをフォーカスしてから操作を受け付けます。
    if (active === pageAction.current || (!pageAction.current && active === document.body))
      (continuation.current ?? emptyState.current)?.focus();
  }, [page, actionStarted]);
  return (
    <AppDialog title="大会の優勝歴" onClose={onClose} scrollBody>
      {items.length > 0 && (
        <ul className="m-0 grid min-w-0 list-none gap-3 p-0">
          {items.map(({ id, name, startsAtMs }) => (
            <li
              key={id}
              className="grid min-w-0 gap-1 rounded-control border border-solid border-line p-3"
            >
              <p className="m-0 font-bold whitespace-pre-line wrap-anywhere">{name}</p>
              <p className="m-0 text-sm text-muted">{dateFormatter.format(startsAtMs)}</p>
              <AppButtonLink
                ref={id === continuationId ? continuation : undefined}
                to={tournamentDetailPath(id)}
                size="compact"
                className="justify-self-start"
                aria-label={`${name}の結果を見る`}
              >
                結果を見る
              </AppButtonLink>
            </li>
          ))}
        </ul>
      )}
      {loading && (
        <p role="status" className="m-0 text-sm text-muted">
          大会の優勝歴を読み込んでいます…
        </p>
      )}
      {!loading && !page && (
        <p role="alert" className="m-0 text-sm text-danger">
          大会の優勝歴を取得できませんでした。
        </p>
      )}
      {page && items.length === 0 && (
        <p ref={emptyState} tabIndex={-1} className="m-0 text-sm text-muted">
          大会の優勝歴はありません。
        </p>
      )}
      {(page?.nextCursor != null || (!page && (actionStarted || !loading))) && (
        <AppButton
          ref={pageAction}
          appearance="secondary"
          size="compact"
          className="self-start"
          isPending={loading}
          onPress={() => {
            pageAction.current?.focus({ preventScroll: true });
            setActionStarted(true);
            if (page?.nextCursor != null) {
              setPrevious(items);
              setCursor(page.nextCursor);
            } else if (!page) retry();
          }}
        >
          {page || (loading && cursor !== null) ? "もっと見る" : "再試行"}
        </AppButton>
      )}
    </AppDialog>
  );
}
