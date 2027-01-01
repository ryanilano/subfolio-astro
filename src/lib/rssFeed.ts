/**
 * The feed cache: scripts/gen-rss.mjs fetches each feed before the build, pages
 * read it here (no network at render). One JSON file per feed URL, never published.
 */
import { readFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { createHash } from "node:crypto";
import { z } from "astro/zod";

/**
 * A feed item's link, or "" unless it is an absolute http(s) URL. The feed
 * publisher is not the site author, so a `javascript:` or `data:` link must
 * never reach an href (audit finding F3, 2026-11-15). Applied when gen-rss
 * writes the cache AND here when it is read, so an older cache is cleaned too.
 */
export function webLink(link: unknown): string {
  const typed = typeof link === "string" ? link.trim() : "";
  // The slashes are required: "https:example.com" parses, but as an href it is a path on this site.
  return /^https?:\/\//i.test(typed) ? (URL.parse(typed)?.href ?? "") : "";
}

const cachedFeed = z.object({
  fetchedAt: z.number().catch(0),
  items: z.array(
    z.object({ title: z.coerce.string(), description: z.coerce.string(), link: z.unknown().transform(webLink) }),
  ),
});

export type CachedFeed = z.infer<typeof cachedFeed>;
export type RssItem = CachedFeed["items"][number];

export function feedCacheFile(feedurl: string): string {
  const name = createHash("sha1").update(feedurl).digest("hex");
  return join(resolve(process.env.SUBFOLIO_RSS_CACHE ?? "./.rss-cache"), `${name}.json`);
}

/** The cached feed, or null when it was never fetched or its file is malformed. */
export function readCachedFeed(feedurl: string): CachedFeed | null {
  try {
    return cachedFeed.parse(JSON.parse(readFileSync(feedCacheFile(feedurl), "utf8")));
  } catch {
    return null; // a missing feed shows an empty list, it never breaks a page
  }
}

export function rssItemsFor(feedurl: string, count = 10): RssItem[] {
  return readCachedFeed(feedurl)?.items.slice(0, count) ?? [];
}
