import {
  readMatchProfiles,
  resolveMatchParticipantList,
  type MatchParticipantClaim,
  type MatchParticipantIdentityRecord,
  type MatchParticipantReader,
} from "@tetraboard/context-record";
import { readCurrentProfiles } from "@tetraboard/context-account";
import { D1AccountProfiles } from "../account/profiles";
import { profilePolicy } from "../account/profilePolicy";
import { redactRetiredParticipants } from "@tetraboard/context-privacy";
import type { ReadableMatch } from "./matchDataContracts";

function matchParticipantReader(db: D1Database): MatchParticipantReader {
  return {
    async readClaims(matchIds) {
      const rows = await db
        .prepare(
          `SELECT match_id,player_id,account_id,state FROM match_participant_accounts
      WHERE match_id IN (${matchIds.map(() => "?").join(",")}) AND state IN ('applied','retired')`,
        )
        .bind(...matchIds)
        .all<MatchParticipantClaim>();
      return rows.results;
    },
    async readDeleted(accountIds) {
      const statements = [];
      for (let offset = 0; offset < accountIds.length; offset += 100) {
        const page = accountIds.slice(offset, offset + 100);
        statements.push(
          db
            .prepare(
              `SELECT id FROM deleted_accounts WHERE id IN (${page.map(() => "?").join(",")})`,
            )
            .bind(...page),
        );
      }
      return (await db.batch<{ id: string }>(statements)).flatMap(({ results }) =>
        results.map(({ id }) => id),
      );
    },
  };
}

export function resolveMatchParticipants(db: D1Database, record: ReadableMatch): Promise<void> {
  return resolveMatchParticipantsBatch(db, [record]);
}

export function resolveMatchParticipantsBatch<T extends { record: MatchParticipantIdentityRecord }>(
  db: D1Database,
  records: T[],
) {
  return resolveMatchParticipantList(
    matchParticipantReader(db),
    records,
    redactRetiredParticipants,
  );
}

export function participantProfiles(db: D1Database, records: ReadableMatch[]) {
  return readMatchProfiles(
    matchParticipantReader(db),
    records,
    (ids) => readCurrentProfiles(new D1AccountProfiles(db), profilePolicy, ids),
    redactRetiredParticipants,
  );
}
