/**
 * Location and metadata stripping for published images (TypeScript, no deps).
 *
 * The /directory route copies content files into the build byte for byte, so a
 * phone photo would ship with its GPS position. This module rewrites the
 * PUBLISHED copy only; the source file on disk is never touched.
 *
 * Design rule: never re-encode. Pixel data (JPEG scan data, PNG IDAT, WebP
 * VP8/VP8L, AVIF/HEIC item data, TIFF strips) is copied untouched. Two modes:
 *
 *   "location" (default): metadata is edited IN PLACE at the same byte length.
 *     Location fields are overwritten (zeros in EXIF, spaces in XMP/IPTC), so
 *     every offset in the file stays valid: MPF secondary images (iPhone gain
 *     maps), HEIF item locations, TIFF strip offsets. ICC profile and EXIF
 *     Orientation are untouched because nothing else changes.
 *
 *   "all": for JPEG, PNG and WebP every metadata block is removed except the
 *     ICC colour profile; a minimal EXIF holding only Orientation is written
 *     back when the photo is rotated. For TIFF, AVIF, HEIC and GIF (where blocks
 *     can't be dropped without rewriting offsets) the location scrub runs plus
 *     in-place blanking of camera/owner fields, the EXIF sub-IFD, XMP and IPTC.
 *
 * Which files: chosen by content (magic bytes), never by extension. Anything
 * that sniffs as JPEG, PNG, WebP, GIF, TIFF (DNG and other TIFF-based raws) or
 * ISO-BMFF HEIF/AVIF is stripped whatever its name. Bytes with no image
 * signature pass through unchanged (they can't hold readable EXIF, XMP or
 * IPTC); if the NAME claims an image, a warning names the file.
 *
 * Fail loud, narrowly: a recognised image whose metadata structure can't be
 * parsed or skipped safely throws a StripError naming the problem (an XMP
 * packet with no end marker, an EXIF value range that overlaps pixel data,
 * more TIFF pages than the guard allows). The route adds the path, so the
 * build stops instead of shipping an image that might still carry a location.
 * Damage outside metadata (a JPEG cut off in its scan data, a PNG cut off in
 * IDAT) does not stop the build: the metadata that is there is scrubbed.
 */

import type { StripMode } from "./strip/bytes.ts";
import { isTiff, stripTiff } from "./strip/exif.ts";
import { isGif, stripGif } from "./strip/gif.ts";
import { isIsoBmff, stripHeif } from "./strip/heif.ts";
import { isJpeg, stripJpeg } from "./strip/jpeg.ts";
import { isPng, stripPng } from "./strip/png.ts";
import { isWebp, stripWebp } from "./strip/webp.ts";

export type { StripMode };

/**
 * Bumped whenever the stripper's output changes, so caches of stripped files
 * (scripts/gen-oplx.mjs) are rebuilt instead of serving an older strip.
 */
export const STRIP_VERSION = 3;

/**
 * Extensions that name an image (lowercase, with dot). Used ONLY to decide
 * whether a file with no image signature deserves a warning; which files are
 * stripped is decided by sniffImage(), from the bytes.
 */
const IMAGE_EXTS = new Set([
  ".jpg", ".jpeg", ".jpe", ".jfif", ".jif", ".mpo", ".png", ".apng", ".webp", ".avif",
  ".avifs", ".heic", ".heics", ".heif", ".hif", ".tif", ".tiff", ".dng", ".gif",
]);

/**
 * In a file NAMED as an image but with no image signature, these mean a
 * damaged image whose metadata is still readable. `<rdf:RDF` is left out on
 * purpose: Inkscape writes it into ordinary SVGs.
 */
const ORPHAN_METADATA_SIGNATURES = ["Exif\0\0", "II*\0", "MM\0*", "<x:xmpmeta", "8BIM"];

interface Format {
  matches: (b: Buffer) => boolean;
  /** May edit `b` in place; returns the bytes to publish. */
  strip: (b: Buffer, mode: StripMode) => Buffer;
}
const FORMATS: Format[] = [
  { matches: isJpeg, strip: stripJpeg },
  { matches: isPng, strip: stripPng },
  { matches: isWebp, strip: stripWebp },
  { matches: isTiff, strip: stripTiff },
  { matches: isIsoBmff, strip: stripHeif },
  { matches: isGif, strip: stripGif },
];

/** Identify an image container from its first bytes. */
function sniffImage(b: Buffer): Format | undefined {
  return FORMATS.find((f) => f.matches(b));
}

/**
 * Strip metadata from `buf`. Returns a new Buffer; `buf` is not modified.
 * The format comes from the bytes (sniffImage); `ext` is informational only.
 * Bytes that aren't a recognised image are returned as a copy.
 */
export function stripImageMetadata(buf: Buffer, _ext: string, mode: StripMode): Buffer {
  const copy = Buffer.from(buf);
  return sniffImage(buf)?.strip(copy, mode) ?? copy;
}

const HOW_TO_FIX =
  "Fix or remove the file, or set strip_location: false (and strip_all_metadata: false) in settings.yml.";

/**
 * A file with no image signature publishes as it is, with a warning when its
 * name claims an image. A damaged header can hide an image whose EXIF/XMP a
 * scanning reader (exiftool) still finds, so that one stops the build.
 */
function checkUnrecognised(relPath: string, body: Buffer): void {
  const dot = relPath.lastIndexOf(".");
  if (dot < 0 || !IMAGE_EXTS.has(relPath.slice(dot).toLowerCase())) return;
  const sig = ORPHAN_METADATA_SIGNATURES.find((x) => body.includes(x, 0, "latin1"));
  if (sig !== undefined) {
    throw new Error(
      `[strip-location] ${relPath}: not a readable image, but it holds metadata (${JSON.stringify(sig)}) ` +
        `that tools can still read. The build stopped rather than publish it. ${HOW_TO_FIX}`,
    );
  }
  console.warn(
    `[strip-location] ${relPath}: no image signature in the bytes, so it can't hold ` +
      `readable EXIF, XMP or IPTC. Published unchanged.`,
  );
}

/**
 * Apply a metadata policy to one published file. `mode` null = unchanged.
 * Files are chosen by content: bytes with no image signature pass through
 * unchanged (with a warning when the name claims an image). A recognised image
 * whose metadata can't be parsed throws an Error naming `relPath`, so the build
 * stops instead of publishing an image that may still carry its GPS position.
 */
export function publishedBytes(relPath: string, body: Buffer, mode: StripMode | null): Buffer {
  if (mode === null) return body;
  if (!sniffImage(body)) {
    checkUnrecognised(relPath, body);
    return body;
  }
  try {
    return stripImageMetadata(body, relPath, mode);
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    throw new Error(
      `[strip-location] ${relPath}: ${why}. Location data could not be removed, so the build ` +
        `stopped rather than publish it. ${HOW_TO_FIX}`,
    );
  }
}
