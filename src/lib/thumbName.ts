/**
 * Where an auto thumbnail lives, shared by its writer (scripts/gen-thumbs.mjs)
 * and its reader (thumbnailPipeline.ts).
 *
 * SVG and WebP sources get a PNG base (`logo.svg` → `logo.svg.png`): sharp can't
 * write SVG, and the base is also the og:image, which crawlers want as PNG/JPEG/GIF.
 */
import { posix } from "node:path";

export function autoThumbName(name: string): string {
  return /\.(svg|webp)$/i.test(name) ? `${name}.png` : name;
}

/** Cache path for a "/"-relative image: `a/b.jpg` → `a/-thumbnails/b.jpg`. */
export function autoThumbPath(relPath: string): string {
  return posix.join(posix.dirname(relPath), "-thumbnails", autoThumbName(posix.basename(relPath)));
}
