import { useState } from "react";
import { roomCodeSchema } from "@tetraboard/protocol";
import { AdminApiError, adminMutation } from "./api";
import { Button } from "./components/ui/button";
import { Card } from "./components/ui/card";
import { Input } from "./components/ui/input";

export function Rooms() {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; error: boolean } | null>(null);

  async function clearRoomName() {
    if (busy) return;
    const parsed = roomCodeSchema.safeParse(code);
    if (!parsed.success) {
      setFeedback({ message: "部屋番号は5桁の数字で入力してください。", error: true });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      await adminMutation(`/api/admin/rooms/${parsed.data}/room-name/clear`, "POST", {});
      setFeedback({ message: "ルーム名を消しました。", error: false });
    } catch (error) {
      setFeedback({
        message:
          error instanceof AdminApiError
            ? error.message
            : "ルーム名を消せませんでした。もう一度お試しください。",
        error: true,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold">ルーム</h1>
      <Card className="gap-3 p-5">
        <form
          className="flex flex-col items-start gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void clearRoomName();
          }}
        >
          <label className="flex flex-col gap-2">
            部屋番号（5桁）
            <Input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={code}
              disabled={busy}
              onChange={(event) => {
                setCode(event.currentTarget.value);
                setFeedback(null);
              }}
            />
          </label>
          <Button type="submit" variant="destructive" disabled={busy} aria-busy={busy}>
            ルーム名を消す
          </Button>
          {feedback && <p role={feedback.error ? "alert" : "status"}>{feedback.message}</p>}
        </form>
      </Card>
    </div>
  );
}
