import { useRatedAvailability } from "../matchmaking/useReversiRatedAvailability";
import { getRoomContract } from "@tetraboard/protocol";
import { useNavigate, useNavigation } from "react-router";
import { LobbyView } from "./LobbyView";
import { LobbyList } from "./LobbyList";
import { useLobby } from "./useLobby";
import { useRoomEntry } from "./useRoomEntry";

export function FourShogiLobbyPage() {
  const navigate = useNavigate();
  const navigation = useNavigation();
  const lobby = useLobby("four-shogi");
  const entry = useRoomEntry("four-shogi");
  const available = useRatedAvailability("four-shogi", true);
  return (
    <LobbyView
      game="four-shogi"
      showRatedMatchmaking={available}
      registrationDraft={entry.registrationDraft}
      name={entry.name}
      roomNameDraft={entry.roomNameDraft}
      roomCode={entry.roomCode}
      mode={entry.mode}
      timeControl={entry.timeControl}
      threePlayerAttackProhibited={entry.threePlayerAttackProhibited}
      isSubmitting={entry.isSubmitting}
      message={entry.message}
      entryFromResult={entry.entryFromResult}
      onNameChange={entry.setName}
      onRoomCodeChange={entry.setRoomCode}
      onModeChange={entry.setMode}
      onTimeControlChange={entry.setTimeControl}
      onThreePlayerAttackChange={entry.setThreePlayerAttackProhibited}
      onClearMessage={entry.clearMessage}
      onSubmitRoom={entry.submitRoom}
      renderRooms={(onJoin) => (
        <LobbyList
          {...lobby}
          rooms={lobby.rooms}
          error={lobby.error}
          loading={lobby.loading}
          isInitialLoading={lobby.isInitialLoading}
          pendingSource={lobby.pendingSource}
          pendingWatchRoomId={
            navigation.state === "loading"
              ? navigation.location?.pathname.match(/^\/rooms\/(\d{5})$/)?.[1]
              : undefined
          }
          onRefresh={() => void lobby.refresh("refresh")}
          onJoin={onJoin}
          onWatch={(roomId, instanceId) =>
            void navigate(`${getRoomContract.pathFor(roomId)}?invite=${instanceId}&watch=1`)
          }
        />
      )}
    />
  );
}
