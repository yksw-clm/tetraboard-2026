import {
  deletionAvatarUploadWindowMs,
  deletionJobLimit,
  deletionRoomLimit,
} from "../domain/deletion";

export interface DeletionJob {
  id: string;
  avatarKey: string | null;
}

export interface DeletionRevocation {
  provider: string | null;
  token: string;
  legacy: boolean;
  requireSuccess: boolean;
  confirmed: boolean;
}

export interface DeletionRevocationClaim {
  id: string;
  expiresAtMs: number;
}

export type DeletionRevocationResult = "success" | "rejected" | "uncertain";

export interface DeletionJobStore {
  readJobs(limit: number): Promise<DeletionJob[]>;
  recordAttempt(accountId: string, now: number): Promise<void>;
  hasRecentAvatarUpload(accountId: string, startedAfter: number): Promise<boolean>;
  readRooms(accountId: string, limit: number): Promise<string[]>;
  finishRoom(accountId: string, roomId: string): Promise<void>;
  hasPendingRooms(accountId: string): Promise<boolean>;
  readRevocations(accountId: string): Promise<DeletionRevocation[]>;
  claimRevocation(
    accountId: string,
    revoke: DeletionRevocation,
    now: number,
  ): Promise<DeletionRevocationClaim | null>;
  markRevocationSending(
    accountId: string,
    revoke: DeletionRevocation,
    claim: DeletionRevocationClaim,
    now: number,
  ): Promise<boolean>;
  recordRevocationResult(
    accountId: string,
    revoke: DeletionRevocation,
    claim: DeletionRevocationClaim,
    result: DeletionRevocationResult,
    now: number,
  ): Promise<boolean>;
  releaseConfirmedRevocation(
    accountId: string,
    revoke: DeletionRevocation,
    now: number,
  ): Promise<boolean>;
  clearAvatarKey(accountId: string, avatarKey: string): Promise<void>;
  completeJob(accountId: string, now: number): Promise<void>;
}

export interface DeletionJobEffects {
  restoreProviderHolds(accountId: string): Promise<void>;
  reapplyDeletion(accountId: string): Promise<void>;
  purgeRoom(accountId: string, roomId: string): Promise<void>;
  purgeMatchmaking(accountId: string): Promise<void>;
  purgeTournaments(accountId: string): Promise<void>;
  deleteFeedback(accountId: string): Promise<void>;
  deleteImages(job: DeletionJob): Promise<void>;
  revokeProviderToken(
    revocation: DeletionRevocation,
    claim: DeletionRevocationClaim,
    permitSend: () => Promise<boolean>,
  ): Promise<DeletionRevocationResult>;
  deleteAccountData(accountId: string): Promise<void>;
  reportRetry(): void;
}

export async function runDeletionJobs(
  store: DeletionJobStore,
  effects: DeletionJobEffects,
  now: () => number,
) {
  const jobs = await store.readJobs(deletionJobLimit);
  for (const job of jobs) {
    try {
      await store.recordAttempt(job.id, now());
      await effects.restoreProviderHolds(job.id);
      const revocations = await store.readRevocations(job.id);
      const requireEarlyRevocation = revocations.some(({ requireSuccess }) => requireSuccess);
      if (requireEarlyRevocation) await revokeProviders(store, effects, job.id, revocations, now);
      await effects.reapplyDeletion(job.id);
      if (await store.hasRecentAvatarUpload(job.id, now() - deletionAvatarUploadWindowMs)) continue;
      for (const roomId of await store.readRooms(job.id, deletionRoomLimit)) {
        await effects.purgeRoom(job.id, roomId);
        await store.finishRoom(job.id, roomId);
      }
      if (await store.hasPendingRooms(job.id)) continue;

      await effects.purgeMatchmaking(job.id);
      await effects.purgeTournaments(job.id);
      await effects.deleteFeedback(job.id);
      await effects.deleteImages(job);
      if (job.avatarKey) await store.clearAvatarKey(job.id, job.avatarKey);
      if (
        !requireEarlyRevocation &&
        !(await revokeProviders(store, effects, job.id, revocations, now))
      )
        continue;
      await effects.deleteAccountData(job.id);
      await store.completeJob(job.id, now());
    } catch {
      effects.reportRetry();
    }
  }
}

async function revokeProviders(
  store: DeletionJobStore,
  effects: DeletionJobEffects,
  id: string,
  revocations: DeletionRevocation[],
  now: () => number,
) {
  let failed = false;
  for (const revoke of revocations) {
    try {
      if (revoke.confirmed) {
        if (!(await store.releaseConfirmedRevocation(id, revoke, now()))) failed = true;
        continue;
      }
      const claim = await store.claimRevocation(id, revoke, now());
      if (!claim) {
        failed = true;
        continue;
      }
      const result = await effects.revokeProviderToken(revoke, claim, () =>
        store.markRevocationSending(id, revoke, claim, now()),
      );
      if (!(await store.recordRevocationResult(id, revoke, claim, result, now()))) failed = true;
    } catch {
      failed = true;
    }
  }
  if (failed) effects.reportRetry();
  return !failed;
}
