/**
 * Which thumbnail a page shows, read from disk: the author's own (in the content
 * tree), else the one scripts/gen-thumbs.mjs made (in the cache), else none.
 * Ports the URL half of FileFolder::get_thumbnail_url(), SPEC-thumbnails §3.5-3.6.
 */
import { existsSync, statSync, type Stats } from "node:fs";
import { join, posix } from "node:path";
import { cacheRoot, contentDir } from "./cachePaths.ts";
import { ladderSources, type Sources } from "./imageLadder.ts";
import { assetUrl } from "./routing.ts";
import { autoThumbPath } from "./thumbName.ts";

const thumbCache = cacheRoot("thumb");

export interface ThumbnailResult {
  kind: "custom" | "auto" | "none";
  /** The `<img>` fallback, "" when kind is "none". An author's file is served as it is. */
  url: string;
  sources: Sources;
}

const NONE: ThumbnailResult = { kind: "none", url: "", sources: { avif: "", webp: "" } };

export async function thumbnailFor(relPath: string): Promise<ThumbnailResult> {
  // "_custom" is the older spelling.
  const custom = ["-thumbnails-custom", "-thumbnails_custom"]
    .map((dir) => posix.join(posix.dirname(relPath), dir, posix.basename(relPath)))
    .find((path) => existsSync(join(contentDir(), path)));
  if (custom === undefined) return autoThumbnailFor(relPath);
  const url = assetUrl(custom);
  return { kind: "custom", url, sources: await ladderSources(join(thumbCache, custom), url) };
}

/** The made thumbnail alone. Its ctime is the cache-buster, as PHP's `?rnd={ctime}`. */
function autoThumbnailFor(relPath: string): ThumbnailResult {
  const thumb = autoThumbPath(relPath);
  let made: Stats;
  try {
    made = statSync(join(thumbCache, thumb));
  } catch {
    return NONE; // the source was too big, already small or unreadable, or the name is too long
  }
  const urlOf = (ext: string) => `${assetUrl(thumb + ext)}?rnd=${Math.floor(made.ctimeMs)}`;
  const sibling = (ext: string) => (existsSync(join(thumbCache, thumb + ext)) ? urlOf(ext) : "");
  return { kind: "auto", url: urlOf(""), sources: { avif: sibling(".avif"), webp: sibling(".webp") } };
}

/**
 * og:image for a folder: its first image with a thumbnail. Always PNG/JPEG/GIF,
 * because crawlers don't reliably take SVG or WebP: an author's thumbnail in those
 * formats gives way to the PNG made from the same source.
 */
export async function ogImageFor(relPaths: string[]): Promise<string | undefined> {
  for (const relPath of relPaths) {
    const { url } = /\.(svg|webp)$/i.test(relPath) ? autoThumbnailFor(relPath) : await thumbnailFor(relPath);
    if (url) return url;
  }
  return undefined;
}
