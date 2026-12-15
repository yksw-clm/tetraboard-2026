import { z } from "zod";

const lastModifiedAtMs = z.int().min(-8_640_000_000_000_000).max(8_640_000_000_000_000);

export const sitemapTournamentsSchema = z.object({
  tournaments: z.array(z.object({ id: z.int().positive(), lastModifiedAtMs })),
});

export const sitemapPostsSchema = z.object({
  posts: z.array(z.object({ publicNumber: z.int().positive(), lastModifiedAtMs })),
});
