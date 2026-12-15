import { onDestroy } from "svelte";
import {
  feedbackInputSchema,
  type FeedbackTechnical,
  type FeedbackInput,
} from "@tetraboard/protocol";
import { createUuid } from "../../client/createUuid.ts";
import { session } from "../../client/session.svelte.ts";
import { sendFeedback, convertFeedbackImage } from "../../client/feedbackApi.ts";

export type FeedbackContext = Pick<FeedbackTechnical, "page" | "game" | "room">;

export function createFeedback(context: FeedbackContext) {
  function emptyDraft() {
    return {
      kind: "" as FeedbackInput["kind"] | "",
      game: context.game,
      body: "",
      expectation: "",
      steps: "",
      technical: true,
    };
  }
  let draft = $state.raw(emptyDraft());
  let attachment: Blob | null = null;
  let preview = $state<string | null>(null);
  let busy = $state(false);
  let submitting = $state(false);
  let message = $state<string | null>(null);
  let receipt = $state<string | null>(null);
  let submissionId = createUuid();
  let frozenInput = $state.raw<FeedbackInput | null>(null);
  let alive = true;

  function currentTechnical() {
    return {
      page: context.page,
      game: draft.game,
      browser: navigator.userAgent.slice(0, 512),
      width: window.innerWidth,
      height: window.innerHeight,
      build: import.meta.env.VITE_APP_REVISION ?? "development",
      ...(context.room ? { room: context.room } : {}),
    };
  }
  onDestroy(() => {
    alive = false;
    if (preview) URL.revokeObjectURL(preview);
  });
  function changed() {
    submissionId = createUuid();
    frozenInput = null;
    message = null;
  }
  function update<K extends keyof typeof draft>(key: K, value: (typeof draft)[K]) {
    if (busy) return;
    changed();
    draft = { ...draft, [key]: value };
  }
  function setAttachment(blob: Blob | null) {
    attachment = blob;
    const url = blob && URL.createObjectURL(blob);
    if (preview) URL.revokeObjectURL(preview);
    preview = url;
  }
  async function selectImage(file: File) {
    if (busy) return;
    busy = true;
    message = null;
    try {
      const blob = await convertFeedbackImage(file);
      if (!alive) return;
      changed();
      setAttachment(blob);
    } catch (err) {
      message = err instanceof Error ? err.message : "画像を読み込めませんでした。";
    } finally {
      busy = false;
    }
  }
  function removeImage() {
    if (busy) return;
    changed();
    setAttachment(null);
  }
  async function submit() {
    if (busy) return;
    const input = feedbackInputSchema.safeParse(
      frozenInput ?? {
        submissionId,
        accountRequired: session.current.status === "signed-in",
        kind: draft.kind,
        game: draft.game,
        body: draft.body,
        expectation: draft.expectation,
        steps: draft.kind === "bug" ? draft.steps : "",
        technical: draft.kind === "bug" && draft.technical ? currentTechnical() : null,
      },
    );
    if (!input.success) {
      message =
        "種別を選び、内容を1〜2,000文字、期待・目的を500文字、再現手順を1,000文字以内で入力してください。";
      return;
    }
    // 再試行時は画面サイズや本人が変わっても同じ送信内容を使います。
    frozenInput = input.data;
    busy = submitting = true;
    message = null;
    try {
      receipt = await sendFeedback(input.data, attachment);
      draft = emptyDraft();
      setAttachment(null);
      frozenInput = null;
    } catch (err) {
      message = err instanceof Error ? err.message : "送信できませんでした。入力を残しています。";
    } finally {
      busy = submitting = false;
    }
  }
  function reset() {
    changed();
    receipt = null;
  }
  return {
    get draft() {
      return draft;
    },
    get technicalInfo() {
      return frozenInput?.technical ?? currentTechnical();
    },
    get preview() {
      return preview;
    },
    get busy() {
      return busy;
    },
    get submitting() {
      return submitting;
    },
    get message() {
      return message;
    },
    get receipt() {
      return receipt;
    },
    update,
    selectImage,
    removeImage,
    submit,
    reset,
  };
}
