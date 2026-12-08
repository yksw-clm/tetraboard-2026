import {
  ownProfileHeaderSchema,
  profileHeaderAccountPath,
  profileHeaderOperationId,
  profileHeaderSourceLimit,
  type OwnProfileHeader,
  type ProfileHeaderOperation,
} from "@tetraboard/protocol/profile-header";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AppButton } from "../../shared/ui/AppButton";
import { AppIcon } from "../../shared/ui/AppIcon";
import { useAccount } from "../account/useAccount";
import { ProfileHeaderImage } from "./ProfileHeaderImage";

const path = `/api${profileHeaderAccountPath}`;
const requestTimeout = 15_000;
const allowedHeaderImageTypes = ["image/jpeg", "image/png", "image/webp"];
const imageActionClasses =
  "size-11 min-h-11 rounded-full border-0 bg-black/50 p-0 text-white enabled:hover:bg-black/65 enabled:hover:text-white data-[hovered=true]:bg-black/65 data-[hovered=true]:text-white";
type Draft = { image: Blob; src: string } | "remove";

function readServerTime(response: Response) {
  const ms = Date.parse(response.headers.get("Date") ?? "");
  return Number.isFinite(ms) ? { ms, capturedAt: performance.now() } : undefined;
}

function canRestoreActionFocus(origin: Element, editorElement: Element | null) {
  const { activeElement, body } = origin.ownerDocument;
  return (
    activeElement === origin ||
    activeElement === body ||
    activeElement === editorElement?.closest('[role="dialog"]')
  );
}

type HeaderEditorProps = {
  viewerRef: string;
  retaining: boolean;
  currentImage?: string;
  disabled?: boolean;
  onChange: () => void;
  onBusyChange: (busy: boolean) => void;
};

export function ProfileHeaderEditor({
  currentImage,
  disabled,
  retaining,
  onBusyChange,
  onChange,
  viewerRef,
}: HeaderEditorProps): ReactNode {
  const {
    user,
    loading,
    revalidating,
    error: sessionError,
    sessionViewerRef,
    isConfirmedSession,
    recheckSupporterSession,
  } = useAccount();
  const ready = !loading && !revalidating && !sessionError && sessionViewerRef === viewerRef;
  const authorized = useCallback(
    () => ready && isConfirmedSession?.(user) === true,
    [ready, isConfirmedSession, user],
  );
  const [view, setView] = useState<OwnProfileHeader>();
  const [viewCheckedBy, setViewCheckedBy] = useState<typeof authorized>();
  const [readFailed, setReadFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [draft, setDraft] = useState<Draft>();
  const [processing, setProcessing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: "error" | "success"; text: string }>();
  const fileInput = useRef<HTMLInputElement>(null);
  const settings = useRef<HTMLFieldSetElement>(null);
  const chooseButton = useRef<HTMLButtonElement>(null);
  const removeButton = useRef<HTMLButtonElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const actionFocus = useRef<Element>(null);
  const pickerPending = useRef<Element>(null);
  const cameraFocus = useRef<Element>(null);
  const attempt = useRef<ProfileHeaderOperation | undefined>(undefined);
  const write = useRef<AbortController | undefined>(undefined);
  const conversion = useRef(0);
  const preview = useRef<string | undefined>(undefined);
  const serverTime = useRef<{ ms: number; capturedAt: number } | undefined>(undefined);
  const ownBusy = processing || saving;
  const busy = disabled || ownBusy || !ready;
  const viewChecked = viewCheckedBy === authorized;
  const actionsBusy = busy || !viewChecked;
  useLayoutEffect(() => {
    onBusyChange(ownBusy);
    return () => onBusyChange(false);
  }, [onBusyChange, ownBusy]);
  const draftSrc = draft && draft !== "remove" ? draft.src : undefined;
  const imageSrc = view?.canReplace && draft !== "remove" ? (draftSrc ?? currentImage) : undefined;
  const showRemove = draft !== "remove" && (view?.hasImage || (view?.canReplace && !!draftSrc));

  useLayoutEffect(() => {
    const origin = actionFocus.current;
    if (actionsBusy || !origin) return;
    actionFocus.current = null;
    if (!canRestoreActionFocus(origin, settings.current)) return;
    if (origin instanceof HTMLButtonElement && origin.isConnected && !origin.disabled) {
      origin.focus({ preventScroll: true });
      return;
    }
    const next =
      (draft === "remove" ? cancelButton.current : null) ??
      chooseButton.current ??
      removeButton.current ??
      settings.current;
    next?.focus();
  }, [actionsBusy, draft]);

  useLayoutEffect(() => {
    const origin = cameraFocus.current;
    if (!origin && !pickerPending.current) return;
    const checked = viewChecked && authorized();
    const camera = chooseButton.current;
    if (checked && !camera) {
      pickerPending.current = null;
      cameraFocus.current = null;
      return;
    }
    if (!origin) return;
    if (!canRestoreActionFocus(origin, fileInput.current)) {
      cameraFocus.current = null;
      return;
    }
    // 再確認後の資格を取得するまで、再描画されたカメラへは戻しません。
    if (busy || !checked) return;
    cameraFocus.current = null;
    camera?.focus({ preventScroll: true });
  });

  useEffect(() => {
    if (!ready) return;
    let active = true;
    const controller = new AbortController();
    function finishRead(next?: OwnProfileHeader) {
      setViewCheckedBy(() => authorized);
      setView(next);
    }
    const timer = setTimeout(() => {
      controller.abort();
      if (active && authorized()) {
        finishRead();
        setReadFailed(true);
      }
    }, requestTimeout);
    void (async () => {
      try {
        const response = await fetch(path, {
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        if (!active || !authorized() || controller.signal.aborted) return;
        if (response.status === 404) {
          finishRead();
          setReadFailed(false);
          return;
        }
        if (response.status === 401) {
          finishRead();
          recheckSupporterSession?.();
          return;
        }
        if (!response.ok) throw new Error("Header settings unavailable");
        const next = ownProfileHeaderSchema.parse(await response.json());
        if (!active || !authorized() || controller.signal.aborted) return;
        if (next.viewerRef !== viewerRef) {
          finishRead();
          recheckSupporterSession?.();
          return;
        }
        serverTime.current = readServerTime(response) ?? serverTime.current;
        finishRead(next);
        setReadFailed(false);
      } catch {
        if (active && authorized()) {
          finishRead();
          setReadFailed(true);
        }
      } finally {
        clearTimeout(timer);
      }
    })();
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [authorized, ready, recheckSupporterSession, refresh, viewerRef]);

  useEffect(() => {
    const input = fileInput.current;
    const cancelPicker = () => {
      pickerPending.current = null;
    };
    input?.addEventListener("cancel", cancelPicker);
    return () => {
      input?.removeEventListener("cancel", cancelPicker);
      conversion.current++;
      write.current?.abort();
      write.current = undefined;
      if (preview.current) URL.revokeObjectURL(preview.current);
    };
  }, []);

  function selectDraft(next?: Draft) {
    if (preview.current) URL.revokeObjectURL(preview.current);
    preview.current = next && next !== "remove" ? next.src : undefined;
    attempt.current = undefined;
    setDraft(next);
    setMessage(undefined);
  }

  async function prepare(file?: File) {
    const origin = pickerPending.current;
    pickerPending.current = null;
    if (
      !file ||
      disabled ||
      write.current ||
      !view?.canReplace ||
      (!origin && (!viewChecked || !authorized()))
    )
      return;
    if (
      !allowedHeaderImageTypes.includes(file.type) ||
      file.size === 0 ||
      file.size > profileHeaderSourceLimit
    ) {
      setMessage({ kind: "error", text: "5 MiB以下のJPEG・PNG・WebP画像を選んでください。" });
      return;
    }
    const selected = ++conversion.current;
    if (origin && canRestoreActionFocus(origin, fileInput.current)) cameraFocus.current = origin;
    setMessage(undefined);
    setProcessing(true);
    try {
      const { convertProfileHeader } = await import("./convertProfileHeader");
      const image = await convertProfileHeader(file);
      if (conversion.current === selected) selectDraft({ image, src: URL.createObjectURL(image) });
    } catch {
      if (conversion.current === selected)
        setMessage({
          kind: "error",
          text: "画像を変換できませんでした。別の画像をお試しください。",
        });
    } finally {
      if (conversion.current === selected) setProcessing(false);
    }
  }

  async function save(focusOrigin: Element) {
    if (
      !draft ||
      !view ||
      actionsBusy ||
      !authorized() ||
      write.current ||
      (draft !== "remove" && !view.canReplace)
    )
      return;
    const operation = attempt.current ?? {
      action: draft === "remove" ? "remove" : "replace",
      operationId: profileHeaderOperationId(
        serverTime.current
          ? serverTime.current.ms + (performance.now() - serverTime.current.capturedAt)
          : Date.now(),
      ),
      version: view.version,
      viewerRef,
    };
    attempt.current = operation;
    const data = new FormData();
    data.set("operation", JSON.stringify(operation));
    if (draft !== "remove") data.set("image", draft.image, "header.webp");
    const controller = new AbortController();
    write.current = controller;
    actionFocus.current = focusOrigin;
    const current = () =>
      write.current === controller && !controller.signal.aborted && authorized();
    const failed = () =>
      setMessage({
        kind: "error",
        text: "ヘッダー画像を保存できませんでした。もう一度お試しください。",
      });
    setSaving(true);
    setMessage(undefined);
    const timer = setTimeout(() => {
      if (current()) failed();
      controller.abort();
      if (write.current === controller) {
        write.current = undefined;
        setSaving(false);
      }
    }, requestTimeout);
    try {
      const response = await fetch(path, {
        method: "POST",
        body: data,
        credentials: "same-origin",
        cache: "no-store",
        signal: controller.signal,
      });
      if (!current()) return;
      if (response.status === 409 || response.status === 401) {
        const result = (await response.json().catch(() => null)) as { code?: string } | null;
        if (!current()) return;
        setView(undefined);
        if (response.status === 401 || result?.code === "session_changed") {
          selectDraft();
          recheckSupporterSession?.();
        } else {
          attempt.current = undefined;
          setMessage({
            kind: "error",
            text: "設定が更新されました。現在の設定を確認してから保存してください。",
          });
          onChange();
          setRefresh((value) => value + 1);
        }
        return;
      }
      if (response.status === 403) {
        failed();
        setView(undefined);
        setRefresh((value) => value + 1);
        return;
      }
      if (!response.ok) throw new Error("Header settings unavailable");
      const next = ownProfileHeaderSchema.parse(await response.json());
      if (!current()) return;
      if (next.viewerRef !== viewerRef) {
        setView(undefined);
        selectDraft();
        recheckSupporterSession?.();
        return;
      }
      serverTime.current = readServerTime(response) ?? serverTime.current;
      setView(next);
      selectDraft();
      setMessage({
        kind: "success",
        text: draft === "remove" ? "ヘッダー画像を削除しました。" : "ヘッダー画像を保存しました。",
      });
      onChange();
    } catch {
      if (current()) failed();
    } finally {
      clearTimeout(timer);
      if (write.current === controller) {
        write.current = undefined;
        if (!controller.signal.aborted) setSaving(false);
      }
    }
  }

  const showSettings = (ready || retaining) && (view || readFailed || draft || message);
  return (
    <>
      <input
        ref={fileInput}
        type="file"
        hidden
        accept={allowedHeaderImageTypes.join(",")}
        onChange={(event) => {
          void prepare(event.currentTarget.files?.[0]);
          event.currentTarget.value = "";
        }}
      />
      {showSettings && (
        <fieldset
          ref={settings}
          tabIndex={-1}
          className="mb-6 flex min-w-0 flex-col gap-3 rounded-lg border border-line p-3"
        >
          <legend className="px-1 font-semibold">
            ヘッダー画像
            <span className="ml-2 inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
              Premium
            </span>
          </legend>
          {view && (
            <>
              {(view.canReplace || showRemove) && (
                <div className="relative aspect-[4/1] w-full rounded-lg bg-surface-muted">
                  <ProfileHeaderImage src={imageSrc} preview />
                  <div className="absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2">
                    {view.canReplace && (
                      <AppButton
                        ref={chooseButton}
                        type="button"
                        appearance="quiet"
                        aria-label={
                          view.hasImage || draftSrc ? "別の画像を選ぶ" : "ヘッダー画像を選ぶ"
                        }
                        className={imageActionClasses}
                        isDisabled={actionsBusy}
                        onPress={(event) => {
                          if (!authorized()) return;
                          cameraFocus.current = null;
                          pickerPending.current = event.target;
                          fileInput.current?.click();
                        }}
                      >
                        <AppIcon name="camera" className="size-6" />
                      </AppButton>
                    )}
                    {showRemove && (
                      <AppButton
                        ref={removeButton}
                        type="button"
                        appearance="quiet"
                        aria-label={
                          view.hasImage ? "ヘッダー画像を削除" : "プレビュー画像を取り消す"
                        }
                        className={
                          view.canReplace
                            ? `${imageActionClasses} absolute left-full ml-2`
                            : imageActionClasses
                        }
                        isDisabled={actionsBusy}
                        onPress={(event) => {
                          if (!authorized()) return;
                          actionFocus.current = event.target;
                          selectDraft(view.hasImage ? "remove" : undefined);
                        }}
                      >
                        <AppIcon name="close" className="size-6" />
                      </AppButton>
                    )}
                  </div>
                </div>
              )}
              {view.canReplace && (
                <p className="text-sm text-muted">JPEG・PNG・WebP（5 MiB以下）</p>
              )}
              {draft === "remove" && (
                <p className="text-sm">保存するとヘッダー画像を削除します。</p>
              )}
              {view.hasImage && !view.canReplace && (
                <p className="text-sm">保存済みの画像は非公開です。ここから削除できます。</p>
              )}
              {!view.canReplace && !view.hasImage && (
                <p className="text-sm">画像を設定できるのはサポーターの資格がある間です。</p>
              )}
              {draft && (
                <div className="flex flex-wrap gap-2">
                  <AppButton
                    ref={cancelButton}
                    type="button"
                    size="compact"
                    appearance="quiet"
                    isDisabled={actionsBusy}
                    onPress={(event) => {
                      if (!authorized()) return;
                      actionFocus.current = event.target;
                      selectDraft();
                    }}
                  >
                    画像の変更を取り消す
                  </AppButton>
                  <AppButton
                    type="button"
                    size="compact"
                    isPending={saving}
                    isDisabled={actionsBusy || (draft !== "remove" && !view.canReplace)}
                    onPress={(event) => void save(event.target)}
                  >
                    ヘッダー画像を保存
                  </AppButton>
                </div>
              )}
            </>
          )}
          {processing && (
            <p role="status" className="text-sm">
              ヘッダー画像を変換しています…
            </p>
          )}
          {readFailed && (
            <div className="flex flex-wrap items-center gap-2">
              <p role="alert" className="text-sm text-danger">
                ヘッダー画像の設定を取得できませんでした。
              </p>
              <AppButton
                type="button"
                size="compact"
                appearance="quiet"
                isDisabled={busy}
                onPress={() => {
                  if (authorized()) setRefresh((value) => value + 1);
                }}
              >
                再試行
              </AppButton>
            </div>
          )}
          {message && (
            <p role={message.kind === "error" ? "alert" : "status"} className="text-sm">
              {message.text}
            </p>
          )}
        </fieldset>
      )}
    </>
  );
}
