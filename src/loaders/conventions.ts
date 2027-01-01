/** What a file or folder name means (SPEC-conventions). */

/** Starts with "-" or ".", or is a sidecar, feature or shortcut. */
export function isHidden(name: string): boolean {
  return /^[-.]|\.(info|ftr|cut)$/.test(name);
}

const THUMBNAIL_DIRS = ["-thumbnails", "-thumbnails-custom", "-thumbnails_custom"];

/** Thumbnail folders are served as raw bytes only and never get a page. */
export function isThumbnailDir(name: string): boolean {
  return THUMBNAIL_DIRS.includes(name);
}

const POSITIONS = ["top", "middle", "bottom"] as const;
export type Position = (typeof POSITIONS)[number];

/** "-t-", "-m-" and "-b-" files are embedded in the folder's page. */
export function positionOf(name: string): Position | undefined {
  return POSITIONS.find((p) => name.startsWith(`-${p.charAt(0)}-`));
}

/** Lowercased, without the dot. "" when there is none or the dot comes first. */
export function extOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

const FILE_ENHANCERS = ["link", "pop", "rss"] as const;
const FOLDER_ENHANCERS = ["slide", "site", "oplx"] as const;

export function fileEnhancerOf(name: string): (typeof FILE_ENHANCERS)[number] | null {
  return FILE_ENHANCERS.find((e) => e === extOf(name)) ?? null;
}

export function folderEnhancerOf(name: string): (typeof FOLDER_ENHANCERS)[number] | null {
  return FOLDER_ENHANCERS.find((e) => e === extOf(name)) ?? null;
}

/** .link and .pop files are anchors in the listing only. */
export function fileHasPage(name: string): boolean {
  const enhancer = fileEnhancerOf(name);
  return enhancer !== "link" && enhancer !== "pop";
}

/** The name without its position prefix, and without its extension when that is an enhancer. */
export function displayName(name: string): string {
  const bare = name.replace(/^-[tmb]-/, "");
  const enhanced = fileEnhancerOf(bare) ?? folderEnhancerOf(bare);
  return enhanced ? bare.slice(0, bare.lastIndexOf(".")) : bare;
}
