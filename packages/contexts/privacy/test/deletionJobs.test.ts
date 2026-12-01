import { expect, test } from "bun:test";
import {
  runDeletionJobs,
  type DeletionJobEffects,
  type DeletionJobStore,
} from "@tetraboard/context-privacy";

test("退会ジョブを順に進め、アップロード中、部屋の残件、失敗のあるジョブは次回へ回す", async () => {
  const jobs = ["uploading", "more-rooms", "purge-failure", "ready"].map((id) => ({
    id,
    avatarKey: null,
  }));
  const events: string[] = [];
  const now = () => 1_000_000;
  const store: DeletionJobStore = {
    async readJobs(limit) {
      events.push(`read-jobs:${limit}`);
      return jobs;
    },
    async recordAttempt(id, attemptedAt) {
      events.push(`attempt:${id}:${attemptedAt}`);
    },
    async hasRecentAvatarUpload(id, startedAfter) {
      events.push(`check-upload:${startedAfter}`);
      return id === "uploading";
    },
    async readRooms(id, limit) {
      events.push(`read-rooms:${limit}`);
      return [`${id}-room`];
    },
    async finishRoom(id, room) {
      events.push(`finish-room:${id}:${room}`);
    },
    async hasPendingRooms(id) {
      return id === "more-rooms";
    },
    async readRevocations() {
      return [
        {
          provider: "google",
          token: "sealed",
          legacy: true,
          requireSuccess: false,
          confirmed: false,
        },
      ];
    },
    async claimRevocation() {
      return { id: "claim", expiresAtMs: 1_030_000 };
    },
    async markRevocationSending() {
      return true;
    },
    async releaseConfirmedRevocation() {
      return true;
    },
    async recordRevocationResult(id) {
      events.push(`clear-token:${id}`);
      return true;
    },
    async clearAvatarKey() {},
    async completeJob(id, completedAt) {
      events.push(`complete:${id}:${completedAt}`);
    },
  };
  const effects: DeletionJobEffects = {
    async restoreProviderHolds() {},
    async reapplyDeletion(id) {
      events.push(`reapply:${id}`);
    },
    async purgeRoom(id, room) {
      events.push(`purge-room:${id}:${room}`);
      if (id === "purge-failure") throw new Error("Room unavailable");
    },
    async purgeMatchmaking(id) {
      events.push(`purge-matchmaking:${id}`);
    },
    async purgeTournaments(id) {
      events.push(`purge-tournaments:${id}`);
    },
    async deleteFeedback(id) {
      events.push(`delete-feedback:${id}`);
    },
    async deleteImages(job) {
      events.push(`delete-images:${job.id}`);
    },
    async revokeProviderToken({ provider, token }) {
      events.push(`revoke:${provider}:${token}`);
      return "success";
    },
    async deleteAccountData(id) {
      events.push(`delete-account:${id}`);
    },
    reportRetry() {
      events.push("retry");
    },
  };

  await runDeletionJobs(store, effects, now);

  expect(events).toEqual([
    "read-jobs:10",
    "attempt:uploading:1000000",
    "reapply:uploading",
    "check-upload:400000",
    "attempt:more-rooms:1000000",
    "reapply:more-rooms",
    "check-upload:400000",
    "read-rooms:100",
    "purge-room:more-rooms:more-rooms-room",
    "finish-room:more-rooms:more-rooms-room",
    "attempt:purge-failure:1000000",
    "reapply:purge-failure",
    "check-upload:400000",
    "read-rooms:100",
    "purge-room:purge-failure:purge-failure-room",
    "retry",
    "attempt:ready:1000000",
    "reapply:ready",
    "check-upload:400000",
    "read-rooms:100",
    "purge-room:ready:ready-room",
    "finish-room:ready:ready-room",
    "purge-matchmaking:ready",
    "purge-tournaments:ready",
    "delete-feedback:ready",
    "delete-images:ready",
    "revoke:google:sealed",
    "clear-token:ready",
    "delete-account:ready",
    "complete:ready:1000000",
  ]);
});
