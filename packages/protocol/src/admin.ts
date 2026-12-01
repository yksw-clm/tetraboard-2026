import { z } from "zod";

export const adminGoogleReauthCode = "google_reauth_required";
export const adminGoogleReauthPath = "/login?destination=admin&reauth=google";

export const adminSessionSchema = z.object({ name: z.string(), username: z.string().nullable() });
export const adminSessionContract = {
  method: "GET",
  path: "/api/admin/session",
  response: adminSessionSchema,
} as const;
