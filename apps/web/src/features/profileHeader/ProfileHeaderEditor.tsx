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
import { useAccount } from "../account/useAccount";
import { ProfileHeaderImage } from "./ProfileHeaderImage";

const path = `/api${profileHeaderAccountPath}`;
const requestTimeout = 15_000;
const allowedHeaderImageTypes = ["image/jpeg", "image/png", "image/webp"];
type Draft = { image: Blob; src: string } | "remove";

function readServerTime(response: Response) {
  const ms = Date.parse(response.headers.get("Date") ?? "");
  return Number.isFinite(ms) ? { ms, capturedAt: performance.now() } : undefined;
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
    error: sessionError,
    sessionViewerRef,
    isConfirmedSession,
    recheckSupporterSession,
  } = useAccount();
  const ready = !loading && !sessionError && sessionViewerRef === viewerRef;
  const authorized = useCallback(
    () => ready && isConfirmedSession?.(user) === true,
    [ready, isConfirmedSession, user],
  );
  const [view, setView] = useState<OwnProfileHeader>();
  const [readFailed, setReadFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [draft, setDraft] = useState<Draft>();
  const [processing, setProcessing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: "error" | "success"; text: string }>();
  const fileInput = useRef<HTMLInputElement>(null);
  const pickerPending = useRef(false);
  const attempt = useRef<ProfileHeaderOperation | undefined>(undefined);
  const write = useRef<AbortController | undefined>(undefined);
  const conversion = useRef(0);
  const preview = useRef<string | undefined>(undefined);
  const serverTime = useRef<{ ms: number; capturedAt: number } | undefined>(undefined);
  const ownBusy = processing || saving;
  useLayoutEffect(() => {
    onBusyChange(ownBusy);
    return () => onBusyChange(false);
  }, [onBusyChange, ownBusy]);
  const draftSrc = draft && draft !== "remove" ? draft.src : undefined;

  useEffect(() => {
    if (!ready) return;
    let active = true;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
      if (active && authorized()) {
        setView(undefined);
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
          setView(undefined);
          setReadFailed(false);
          return;
        }
        if (response.status === 401) {
          setView(undefined);
          recheckSupporterSession?.();
          return;
        }
        if (!response.ok) throw new Error("Header settings unavailable");
        const next = ownProfileHeaderSchema.parse(await response.json());
        if (!active || !authorized() || controller.signal.aborted) return;
        if (next.viewerRef !== viewerRef) {
          setView(undefined);
          recheckSupporterSession?.();
          return;
        }
        serverTime.current = readServerTime(response) ?? serverTime.current;
        setView(next);
        setReadFailed(false);
      } catch {
        if (active && authorized()) {
          setView(undefined);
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

  useEffect(
    () => () => {
      conversion.current++;
      write.current?.abort();
      write.current = undefined;
      if (preview.current) URL.revokeObjectURL(preview.current);
    },
    [],
  );

  function selectDraft(next?: Draft) {
    if (preview.current) URL.revokeObjectURL(preview.current);
    preview.current = next && next !== "remove" ? next.src : undefined;
    attempt.current = undefined;
    setDraft(next);
    setMessage(undefined);
  }

  async function prepare(file?: File) {
    const pickedWhileAuthorized = pickerPending.current;
    pickerPending.current = false;
    if (!file || disabled || write.current || (!pickedWhileAuthorized && !authorized())) return;
    if (
      !allowedHeaderImageTypes.includes(file.type) ||
      file.size === 0 ||
      file.size > profileHeaderSourceLimit
    ) {
      setMessage({ kind: "error", text: "5 MiB以下のJPEG・PNG・WebP画像を選んでください。" });
      return;
    }
    const selected = ++conversion.current;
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

  async function save() {
    if (
      !draft ||
      !view ||
      disabled ||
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
  const busy = disabled || ownBusy || !ready;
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
        <fieldset className="mb-6 flex min-w-0 flex-col gap-3 rounded-lg border border-line p-3">
          <legend className="px-1 font-semibold">ヘッダー画像</legend>
          <p className="text-sm text-muted">
            資格がある間は、マイページと公開プロフィールに表示されます。ログインしていない人にも画像が見え、サポーターであることが分かります。
            資格が終わると非公開になります。最新の1枚は自分で削除するか退会するまで保存され、資格が戻ると自動で再公開されます。
          </p>
          {view && (
            <>
              {draft === "remove" ? (
                <p className="text-sm">保存するとヘッダー画像を削除します。</p>
              ) : (
                <ProfileHeaderImage src={draftSrc ?? currentImage} preview />
              )}
              {view.hasImage && !view.canReplace && (
                <p className="text-sm">保存済みの画像は非公開です。ここから削除できます。</p>
              )}
              {!view.canReplace && !view.hasImage && (
                <p className="text-sm">画像を設定できるのはサポーターの資格がある間です。</p>
              )}
              <div className="flex flex-wrap gap-2">
                {view.canReplace && (
                  <AppButton
                    type="button"
                    size="compact"
                    appearance="secondary"
                    isDisabled={busy}
                    onPress={() => {
                      if (!authorized()) return;
                      pickerPending.current = true;
                      fileInput.current?.click();
                    }}
                  >
                    {view.hasImage || draftSrc ? "別の画像を選ぶ" : "ヘッダー画像を選ぶ"}
                  </AppButton>
                )}
                {view.hasImage && draft !== "remove" && (
                  <AppButton
                    type="button"
                    size="compact"
                    appearance="quiet"
                    isDisabled={busy}
                    onPress={() => {
                      if (authorized()) selectDraft("remove");
                    }}
                  >
                    ヘッダー画像を削除
                  </AppButton>
                )}
                {draft && (
                  <>
                    <AppButton
                      type="button"
                      size="compact"
                      appearance="quiet"
                      isDisabled={busy}
                      onPress={() => {
                        if (authorized()) selectDraft();
                      }}
                    >
                      画像の変更を取り消す
                    </AppButton>
                    <AppButton
                      type="button"
                      size="compact"
                      isPending={saving}
                      isDisabled={busy || (draft !== "remove" && !view.canReplace)}
                      onPress={() => void save()}
                    >
                      ヘッダー画像を保存
                    </AppButton>
                  </>
                )}
              </div>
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
