/**
 * Fetch every feed a .rss file names, before `astro build` (see package.json).
 * Pages then read only the cache (src/lib/rssFeed.ts). It persists across builds,
 * so a feed's `cache:` seconds count as in the PHP engine (Subfolio.php:1535-1579).
 *
 * Works offline: a failed fetch keeps the old cache, or writes an empty list when
 * there is none. One bad feed never breaks the build.
 */
import Parser from "rss-parser";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { contentDir } from "../src/lib/cachePaths.ts";
import { ContentTree } from "../src/lib/contentWalk.ts";
import { feedCacheFile, readCachedFeed, webLink } from "../src/lib/rssFeed.ts";
import { readYaml } from "../src/loaders/yaml.ts";

const strictParser = new Parser();
/**
 * For malformed XML, such as FeedBurner's mismatched close tags. sax's loose mode
 * uppercases names, so they are lowercased again for rss-parser. That breaks
 * RSS 1.0's `rdf:RDF` root, which is why this one never goes first.
 */
const tolerantParser = new Parser({
  xml2js: { strict: false, normalizeTags: true, attrNameProcessors: [(name) => name.toLowerCase()] },
});

/** A page that parses but is no feed (a dead feed URL serving HTML) is an empty feed, not a failure. */
function emptyIfNotAFeed(err) {
  if (/not recognized/i.test(err.message)) return { items: [] };
  throw err;
}

async function fetchItems(feedurl, count) {
  const feed = await strictParser
    .parseURL(feedurl)
    .catch(emptyIfNotAFeed)
    .catch(() => tolerantParser.parseURL(feedurl).catch(emptyIfNotAFeed));
  return feed.items.slice(0, count).map((item) => ({
    title: item.title ?? "",
    description: item.contentSnippet ?? item.content ?? item.summary ?? "",
    link: webLink(item.link),
  }));
}

function writeCache(feedurl, fetchedAt, items) {
  const file = feedCacheFile(feedurl);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ feedurl, fetchedAt, items }, null, 2));
}

/** Returns "fresh", "fetched" or "failed". */
async function refresh(feedurl, { count, cache }) {
  const cached = readCachedFeed(feedurl);
  const maxAge = Number(cache) >= 0 ? Math.floor(Number(cache)) : 3600;
  if (cached && Date.now() - cached.fetchedAt < maxAge * 1000) return "fresh";
  try {
    writeCache(feedurl, Date.now(), await fetchItems(feedurl, Number(count) > 0 ? Math.floor(Number(count)) : 10));
    return "fetched";
  } catch (err) {
    if (!cached) writeCache(feedurl, 0, []);
    console.warn(`[gen-rss] fetch failed for ${feedurl}: ${err.message}`);
    return "failed";
  }
}

// One fetch per URL: the first .rss file that names it sets the count and cache time.
const feeds = new Map();
const tally = { fetched: 0, fresh: 0, failed: 0, skipped: 0 };
const root = contentDir();
for (const relPath of new ContentTree(root).walkFiles()) {
  if (!relPath.toLowerCase().endsWith(".rss")) continue;
  const spec = readYaml(join(root, relPath));
  const feedurl = typeof spec.feedurl === "string" ? spec.feedurl.trim() : "";
  if (!feedurl) tally.skipped++;
  else if (!feeds.has(feedurl)) feeds.set(feedurl, spec);
}
for (const [feedurl, spec] of feeds) tally[await refresh(feedurl, spec)]++;
console.log(
  `[gen-rss] ${feeds.size} feed(s) → ${tally.fetched} fetched, ${tally.fresh} fresh, ${tally.failed} failed, ${tally.skipped} skipped`,
);
