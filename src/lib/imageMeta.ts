/**
 * An image's own size, and the frame its author asked for in the file name:
 * `@2x` retina, `@2x-s` with a shadow, `@2x-b` with a browser bar (both retina too).
 * SPEC-thumbnails §3.7, §3.10.
 */
import { join, sep } from "node:path";
import sharp from "sharp";
import { contentDir } from "./cachePaths.ts";

export interface ImageMeta {
  /** 0 when sharp can't read the file, like height. */
  width: number;
  height: number;
  isRetina: boolean;
  hasShadow: boolean;
  hasBrowser: boolean;
}

export async function imageMetaFor(relPath: string): Promise<ImageMeta> {
  const suffix = /@2x(-[sb])?(\.[^.]*)?$/.exec(relPath);
  const frame = { isRetina: suffix !== null, hasShadow: suffix?.[1] === "-s", hasBrowser: suffix?.[1] === "-b" };
  return { ...(await sizeOf(relPath)), ...frame };
}

async function sizeOf(relPath: string): Promise<{ width: number; height: number }> {
  const path = join(contentDir(), relPath);
  const unknown = { width: 0, height: 0 };
  if (!path.startsWith(contentDir() + sep)) return unknown;
  return sharp(path)
    .metadata()
    .then(({ width, height }) => ({ width, height }), () => unknown);
}
