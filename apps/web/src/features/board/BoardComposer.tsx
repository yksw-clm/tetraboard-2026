import {
  boardTextLength,
  boardTextLimit,
  type BoardAttachment as Attachment,
  type BoardPostInput,
} from "@tetraboard/protocol/board";
import { gameCatalog, gameIds, isGameId, type GameId } from "@tetraboard/protocol/games";
import { useId, useRef, useState, type FormEvent } from "react";
import { createUuid } from "../../shared/createUuid";
import { AppAvatar } from "../../shared/ui/AppAvatar";
import { AppButton, AppButtonLink } from "../../shared/ui/AppButton";
import { AppCard } from "../../shared/ui/AppCard";
import type { RegistrationDestination } from "../account/registrationReturn";
import { useAccount } from "../account/useAccount";
import { mutationError } from "./boardApi";
import { canStartBoardWrite } from "./boardViewer";
import { BoardAttachment } from "./BoardAttachment";
import { BoardAttachmentPicker } from "./BoardAttachmentPicker";
import { BoardLinkDialog } from "./BoardLinkDialog";
import type { BoardWrite } from "./useBoardData";

export type BoardSubmission = { id: string; contentKey: string };

type Props = {
  posting: { acceptingPosts: boolean; postingStopped: boolean };
  returnTo: string;
  placeholder: string;
  initialText?: string;
  onTextChange?: (text: string) => void;
  submission?: {
    getSubmission: () => BoardSubmission | null;
    setSubmission: (submission: BoardSubmission | null) => void;
  };
  reply?: boolean;
  busy: boolean;
  write: BoardWrite;
  attachmentEditor?: {
    game: GameId;
    value: Attachment | null;
    onChange: (value: Attachment | null) => void;
    onGameChange?: (game: GameId) => void;
  };
  onSubmit: (input: BoardPostInput, signal: AbortSignal) => Promise<void>;
};

export function BoardComposer({
  posting,
  returnTo,
  placeholder,
  initialText = "",
  onTextChange,
  submission,
  reply,
  busy,
  write,
  attachmentEditor,
  onSubmit,
}: Props) {
  const account = useAccount();
  const description = useId();
  const [accountChecked, setAccountChecked] = useState(!account.loading);
  if (!accountChecked && !account.loading) setAccountChecked(true);
  const [text, setText] = useState(initialText);
  const [linkDestination, setLinkDestination] = useState<RegistrationDestination | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pickerAttachmentKey, setPickerAttachmentKey] = useState<string | null>(null);
  const [attachmentRevision, setAttachmentRevision] = useState(0);
  const localSubmission = useRef<BoardSubmission | null>(null);
  const getSubmission = () => (submission ? submission.getSubmission() : localSubmission.current);
  function setSubmission(value: BoardSubmission | null) {
    if (submission) submission.setSubmission(value);
    else localSubmission.current = value;
  }
  const composing = useRef(false);
  const count = boardTextLength(text);
  const canSubmit = count > 0 && count <= boardTextLimit;
  const submitLabel = reply ? "返信する" : "投稿する";
  const unlinked = !account.user || account.user.isGuest;
  const checkingAccount = !accountChecked && account.loading && !account.user;
  const requiresSetup = !unlinked && !account.user?.profileCompleted;
  const canCompose =
    posting.acceptingPosts &&
    !posting.postingStopped &&
    !account.error &&
    !checkingAccount &&
    !requiresSetup;
  const attachment = attachmentEditor?.value ?? null;
  const attachmentKey = JSON.stringify(attachment);
  const game = attachmentEditor?.game;
  const changeGame = attachmentEditor?.onGameChange;
  const contentKey = JSON.stringify([text, game, attachment]);
  const draft: NonNullable<RegistrationDestination["boardDraft"]> = reply
    ? { kind: "reply", text }
    : {
        kind: "post",
        text,
        ...(changeGame ? { game, ...(attachment ? { attachment } : {}) } : {}),
      };
  const pickerOpen = canCompose && !busy && !pending && pickerAttachmentKey === attachmentKey;
  if (pickerAttachmentKey !== null && !pickerOpen) setPickerAttachmentKey(null);
  const activeLink =
    canCompose &&
    unlinked &&
    canSubmit &&
    linkDestination?.path === returnTo &&
    JSON.stringify(linkDestination.boardDraft) === JSON.stringify(draft)
      ? linkDestination
      : null;
  if (linkDestination && !activeLink) setLinkDestination(null);

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (
      !canCompose ||
      !canStartBoardWrite(account) ||
      busy ||
      pending ||
      activeLink ||
      pickerOpen ||
      composing.current ||
      !canSubmit
    )
      return;
    if (unlinked) {
      setLinkDestination({ path: returnTo, boardDraft: draft });
      return;
    }
    void write(async (signal) => {
      setPending(true);
      setError(null);
      try {
        let request = getSubmission();
        if (request?.contentKey !== contentKey) {
          request = { contentKey, id: createUuid() };
          setSubmission(request);
        }
        await onSubmit(
          { text, requestId: request.id, ...(attachment ? { attachment } : {}) },
          signal,
        );
        if (signal.reason?.name === "AbortError") return;
        setText("");
        onTextChange?.("");
        setSubmission(null);
        if (attachment) attachmentEditor?.onChange(null);
      } catch (error) {
        setError(mutationError(error, `${reply ? "返信" : "投稿"}を送信できませんでした。`));
      } finally {
        setPending(false);
      }
    });
  }

  let controls;
  if (!posting.acceptingPosts) {
    controls = <p>現在、掲示板への投稿を受け付けていません。投稿は閲覧できます。</p>;
  } else if (posting.postingStopped) {
    controls = <p>このアカウントは掲示板への投稿を停止されています。</p>;
  } else if (account.error) {
    controls = (
      <>
        <p role="alert">{account.error}</p>
        <AppButton
          appearance="secondary"
          isPending={account.pendingSource === "board-retry"}
          isDisabled={account.loading}
          onPress={() => void account.refresh("board-retry")}
        >
          再試行
        </AppButton>
      </>
    );
  } else if (checkingAccount) {
    controls = <p role="status">ログイン状態を確認しています…</p>;
  } else if (requiresSetup) {
    controls = (
      <>
        <p>プロフィールの初回設定を完了すると投稿できます。</p>
        <AppButtonLink to="/account/setup">プロフィールを設定する</AppButtonLink>
      </>
    );
  } else {
    controls = (
      <form className="grid gap-3" onSubmit={submit}>
        {account.loading && <p role="status">ログイン状態を確認しています…</p>}
        {changeGame && (
          <div className="grid justify-items-start gap-1.5">
            <label htmlFor={`${description}-game`} className="font-semibold">
              投稿先のゲーム
            </label>
            <select
              id={`${description}-game`}
              className="min-h-11 max-w-full rounded-control border border-solid border-line bg-white px-3 text-base text-ink focus-visible:outline-[3px] focus-visible:outline-focus disabled:bg-surface-muted"
              value={game}
              disabled={!!attachment || pending}
              aria-describedby={attachment ? `${description}-game-locked` : undefined}
              onChange={(event) => {
                const next = event.currentTarget.value;
                if (isGameId(next)) changeGame(next);
              }}
            >
              {gameIds.map((id) => (
                <option key={id} value={id}>
                  {gameCatalog[id].name}
                </option>
              ))}
            </select>
            {attachment && (
              <p id={`${description}-game-locked`} className="text-muted">
                投稿先を変更するには、添付を外してください。
              </p>
            )}
          </div>
        )}
        <div className="flex min-w-0 items-start gap-2">
          {account.user && <AppAvatar src={account.user.avatarUrl} />}
          <textarea
            rows={3}
            className="min-w-0 flex-1 resize-y rounded-control border border-solid border-line bg-white p-3 text-base text-ink wrap-anywhere focus-visible:outline-[3px] focus-visible:outline-focus"
            aria-label={placeholder}
            aria-describedby={description}
            placeholder={placeholder}
            value={text}
            readOnly={pending}
            onChange={(event) => {
              setSubmission(null);
              setText(event.currentTarget.value);
              onTextChange?.(event.currentTarget.value);
            }}
            onCompositionStart={() => {
              composing.current = true;
            }}
            onCompositionEnd={() => {
              composing.current = false;
            }}
            onKeyDown={(event) => {
              if (
                event.key !== "Enter" ||
                !(event.ctrlKey || event.metaKey) ||
                event.nativeEvent.isComposing ||
                event.keyCode === 229 ||
                composing.current
              )
                return;
              event.preventDefault();
              submit();
            }}
          />
        </div>
        {attachment && <BoardAttachment key={attachmentRevision} {...attachment} />}
        {attachmentEditor && (
          <div className="flex flex-wrap items-center gap-2">
            <AppButton
              appearance="secondary"
              size="compact"
              isDisabled={busy || pending}
              onPress={() => setPickerAttachmentKey(attachmentKey)}
            >
              {attachment ? "変更" : "棋譜を添付"}
            </AppButton>
            {attachment && (
              <AppButton
                appearance="quiet"
                size="compact"
                isDisabled={busy || pending}
                onPress={() => {
                  setSubmission(null);
                  attachmentEditor.onChange(null);
                }}
              >
                添付を外す
              </AppButton>
            )}
          </div>
        )}
        {error && (
          <p role="alert" className="text-danger">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-end gap-3">
          <span id={description} className={count > boardTextLimit ? "text-danger" : "text-muted"}>
            {count}/{boardTextLimit}
          </span>
          <AppButton
            type="submit"
            isPending={pending}
            isDisabled={busy || account.loading || !canSubmit}
          >
            {submitLabel}
          </AppButton>
        </div>
      </form>
    );
  }

  return (
    <AppCard className="min-w-0 gap-3 text-sm">
      {controls}
      {attachmentEditor && pickerOpen && (
        <BoardAttachmentPicker
          game={attachmentEditor.game}
          attachment={attachment}
          hasHistory={!!account.user}
          onClose={() => setPickerAttachmentKey(null)}
          onConfirm={(next) => {
            attachmentEditor.onChange(next);
            // 同じ対局を再確定した場合も、取得済みの盤面を読み直します。
            setAttachmentRevision((revision) => revision + 1);
            setPickerAttachmentKey(null);
          }}
        />
      )}
      {activeLink && (
        <BoardLinkDialog destination={activeLink} onClose={() => setLinkDestination(null)} />
      )}
    </AppCard>
  );
}
