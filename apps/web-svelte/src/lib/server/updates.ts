import {
  announcementListSchema,
  announcementDetailSchema,
  announcementKindLabels,
} from "@tetraboard/protocol";
import {
  publicHeaders,
  readPublic,
  type PublicEnvironment,
  type SetHeaders,
} from "./publicPage.ts";

export async function updatesPage(env: PublicEnvironment, set: SetHeaders, url: URL, id?: string) {
  publicHeaders(set);
  const cursor = id ? null : url.searchParams.get("cursor");
  const result = id
    ? await readPublic(
        env,
        "/api/announcements/" + encodeURIComponent(id),
        announcementDetailSchema,
      )
    : await readPublic(
        env,
        "/api/announcements" + (cursor ? "?cursor=" + encodeURIComponent(cursor) : ""),
        announcementListSchema,
      );
  return {
    shell: { homeLabel: "ロビーへ", background: "page" as const, ownMain: true },
    labels: announcementKindLabels,
    id,
    cursor,
    result,
  };
}
