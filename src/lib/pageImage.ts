/**
 * A folder sidecar's `image:` as a page image, or null when it can't be published:
 * the caller then falls back to the first thumbnail, so a bad sidecar never stops the build.
 *   https://...           kept
 *   /directory/<path>     the raw-bytes URL form, read from the content root
 *   /<path>               from the content root
 *   <name>, sub/<name>    from the folder that owns the sidecar
 */
import { ContentTree } from "./contentWalk.ts";

export type PageImage = { kind: "url"; url: string } | { kind: "content"; relPath: string };

/** The sidecar's path, from the content root. */
function fromRoot(value: string, relDir: string): string {
  const path = value.startsWith("/") ? value.replace(/^\/(directory\/)?/, "") : `${relDir}/${value}`;
  return path.split("/").filter((part) => part !== "" && part !== ".").join("/");
}

export function resolvePageImage(raw: string | undefined, relDir: string, contentRoot: string): PageImage | null {
  const value = raw?.trim() ?? "";
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) {
    return /^https?:\/\//i.test(value) && URL.canParse(value) ? { kind: "url", url: value } : null;
  }
  const relPath = fromRoot(value, relDir);
  // The raw route's own policy decides, or og:image would point at a 404.
  return new ContentTree(contentRoot).resolveFile(relPath) === null ? null : { kind: "content", relPath };
}
