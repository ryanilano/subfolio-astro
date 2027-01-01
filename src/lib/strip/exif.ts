/** TIFF directories (an EXIF blob or a whole .tif) and the IPTC and Photoshop blocks that nest with them. */
import { need, StripError, startsWithAscii } from "./bytes.ts";
import type { Span, StripMode } from "./bytes.ts";
import { scrubXmp } from "./xmp.ts";

const TYPE_SIZE: Record<number, number> = {
  1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 13: 4,
};

const TAG_EXIF_IFD = 0x8769;
const TAG_GPS_IFD = 0x8825;
const TAG_INTEROP_IFD = 0xa005;
const TAG_XMP = 700;
const TAG_IPTC = 33723;
const TAG_PHOTOSHOP = 34377;
const TAG_ORIENTATION = 0x0112;
const TAG_JPEG_THUMB_OFFSET = 513;
const TAG_JPEG_THUMB_LENGTH = 514;

const SUB_IFD_TAGS = new Set([TAG_EXIF_IFD, TAG_GPS_IFD, TAG_INTEROP_IFD]);

/** Tags listing where image data starts, with the tag listing its lengths: strips, tiles. */
const IMAGE_DATA_TAGS = [[273, 279], [324, 325]] as const;

/** IFD0 fields blanked in "all" mode: text that names a camera, owner or time. */
const ALL_MODE_BLANK_TAGS = new Set([
  0x010e, // ImageDescription
  0x010f, // Make
  0x0110, // Model
  0x0131, // Software
  0x0132, // DateTime
  0x013b, // Artist
  0x013c, // HostComputer
  0x8298, // Copyright
  0x9c9b, 0x9c9c, 0x9c9d, 0x9c9e, 0x9c9f, // XPTitle/Comment/Author/Keywords/Subject
  0xc4a5, // PrintIM
]);

/** GeoTIFF georeferencing: pixel scale, tiepoints, transformation, GeoKeys. */
const GEOTIFF_TAGS = new Set([33550, 33922, 34264, 34735, 34736, 34737]);

/** Tags whose value is a metadata block of its own. */
const BLOCK_SCRUBBERS = new Map<number, (block: Span, mode: StripMode) => void>([
  [TAG_XMP, scrubXmp],
  [TAG_IPTC, scrubIptc],
  [TAG_PHOTOSHOP, scrub8bim],
]);

/** More pages than this stops the build rather than leave pages unchecked. */
const MAX_TIFF_PAGES = 64;

/** What is being zeroed (for the error) and the largest value that is data, not a corrupt count. */
interface ZeroLimit {
  what: string;
  maxValue: number;
}
const GPS_LIMIT: ZeroLimit = { what: "GPS", maxValue: 4096 };
const EXIF_LIMIT: ZeroLimit = { what: "EXIF", maxValue: 16 * 1024 * 1024 };
const GEOTIFF_LIMIT: ZeroLimit = { what: "GeoTIFF", maxValue: 16 * 1024 * 1024 };
const TEXT_LIMIT: ZeroLimit = { what: "IFD0 text", maxValue: 16 * 1024 * 1024 };

function isBigTiff(b: Buffer): boolean {
  if (b.length < 8) return false;
  if (b[0] === 0x49 && b[1] === 0x49) return b.readUInt16LE(2) === 43;
  if (b[0] === 0x4d && b[1] === 0x4d) return b.readUInt16BE(2) === 43;
  return false;
}

function isTiffHeader(buf: Buffer, at: number): boolean {
  if (at + 8 > buf.length) return false;
  const a = buf[at], b = buf[at + 1];
  if (a === 0x49 && b === 0x49) return buf.readUInt16LE(at + 2) === 42;
  if (a === 0x4d && b === 0x4d) return buf.readUInt16BE(at + 2) === 42;
  return false;
}

/** The span starts at the TIFF header; every offset in the file counts from there. */
interface Tiff extends Span {
  le: boolean;
}

type ByteRange = [from: number, to: number];

interface TiffScrub extends Tiff {
  mode: StripMode;
  /** TIFF-relative ranges that must never be zeroed. */
  keep: ByteRange[];
  /** Pages and sub-directories already handled. */
  seen: Set<number>;
}

function openTiff(span: Span): Tiff {
  return { ...span, le: span.buf[span.start] === 0x49 };
}

function u16(t: Tiff, off: number): number {
  const at = t.start + off;
  need(at + 2 <= t.end, "EXIF offset out of range");
  return t.le ? t.buf.readUInt16LE(at) : t.buf.readUInt16BE(at);
}
function u32(t: Tiff, off: number): number {
  const at = t.start + off;
  need(at + 4 <= t.end, "EXIF offset out of range");
  return t.le ? t.buf.readUInt32LE(at) : t.buf.readUInt32BE(at);
}

interface Entry {
  pos: number; // TIFF-relative offset of the 12-byte entry
  tag: number;
  type: number;
  count: number;
  valueOff: number; // TIFF-relative offset of the value bytes
  size: number; // byte length of the value
}

function readIfd(t: Tiff, ifdOff: number): { entries: Entry[]; next: number } {
  const n = u16(t, ifdOff);
  need(t.start + ifdOff + 2 + n * 12 + 4 <= t.end, "EXIF directory runs past the data");
  const entries: Entry[] = [];
  for (let i = 0; i < n; i++) {
    const pos = ifdOff + 2 + i * 12;
    const tag = u16(t, pos);
    const type = u16(t, pos + 2);
    const count = u32(t, pos + 4);
    const size = (TYPE_SIZE[type] ?? 1) * count;
    const valueOff = size <= 4 ? pos + 8 : u32(t, pos + 8);
    entries.push({ pos, tag, type, count, valueOff, size });
  }
  return { entries, next: u32(t, ifdOff + 2 + n * 12) };
}

function valueInRange(t: Tiff, e: Entry): boolean {
  return e.valueOff >= 0 && t.start + e.valueOff + e.size <= t.end;
}

// --------------------------------------------------- what must never be zeroed

/** Protect a directory table and list its entries. Lenient: none when it can't be read. */
function protectTable(t: Tiff, off: number, keep: ByteRange[]): Entry[] {
  try {
    keep.push([off, off + 2 + u16(t, off) * 12 + 4]);
    return readIfd(t, off).entries;
  } catch {
    return [];
  }
}

/** Offsets of the EXIF, GPS and interop directories these entries point to. */
function subIfdOffsets(t: Tiff, entries: Entry[]): number[] {
  return entries.flatMap((e) => {
    if (!SUB_IFD_TAGS.has(e.tag) || t.start + e.valueOff + 4 > t.end) return [];
    const sub = u32(t, e.valueOff);
    return sub > 0 ? [sub] : [];
  });
}

/** The values of a SHORT or LONG entry; none when it is missing or can't be read. */
function readNumbers(t: Tiff, e: Entry | undefined): number[] {
  if (!e || (e.type !== 3 && e.type !== 4) || e.count > 1_000_000 || !valueInRange(t, e)) return [];
  const [read, width] = e.type === 3 ? [u16, 2] as const : [u32, 4] as const;
  return Array.from({ length: e.count }, (_, i) => read(t, e.valueOff + i * width));
}

/** Where this page's image data lies: strips, tiles and the JPEG thumbnail. */
function imageData(t: Tiff, entries: Entry[]): ByteRange[] {
  const find = (tag: number) => entries.find((x) => x.tag === tag);
  const ranges: ByteRange[] = [];
  for (const [offsetsTag, lengthsTag] of IMAGE_DATA_TAGS) {
    const lengths = readNumbers(t, find(lengthsTag));
    for (const [i, from] of readNumbers(t, find(offsetsTag)).entries()) {
      const length = lengths[i];
      if (length === undefined) break;
      ranges.push([from, from + length]);
    }
  }
  // JPEGInterchangeFormat/Length are single LONGs held inline.
  const thumb = find(TAG_JPEG_THUMB_OFFSET), thumbLength = find(TAG_JPEG_THUMB_LENGTH);
  if (thumb && thumbLength) {
    const from = u32(t, thumb.pos + 8);
    ranges.push([from, from + u32(t, thumbLength.pos + 8)]);
  }
  return ranges;
}

/** Every directory table (pages and three levels of sub-directories) and all image data. */
function protectedRanges(t: Tiff, pages: number[]): ByteRange[] {
  const keep: ByteRange[] = [];
  for (const page of pages) {
    const entries = protectTable(t, page, keep);
    let level = entries;
    for (let depth = 0; depth < 3; depth++) {
      level = subIfdOffsets(t, level).flatMap((off) => protectTable(t, off, keep));
    }
    for (const range of imageData(t, entries)) keep.push(range);
  }
  return keep;
}

// -------------------------------------------------------------------- zeroing

/**
 * Zero one entry's out-of-line value, refusing (StripError) when the range is
 * implausibly large or overlaps a directory or image data: a corrupt count must
 * never zero pixels. A value that lies outside the data holds nothing to zero.
 */
function zeroValue(t: TiffScrub, e: Entry, { what, maxValue }: ZeroLimit): void {
  if (e.size <= 4) return;
  need(e.size <= maxValue, `${what} value of ${e.size} bytes is implausibly large (corrupt count)`);
  if (!valueInRange(t, e)) return;
  const a = e.valueOff, b = e.valueOff + e.size;
  need(
    !t.keep.some(([x, y]) => a < y && x < b),
    `${what} value at ${a}..${b} overlaps image data or a directory (corrupt entry)`,
  );
  t.buf.fill(0, t.start + a, t.start + b);
}

/** Empty the directory an entry points to. */
function emptySubIfd(t: TiffScrub, e: Entry, limit: ZeroLimit): void {
  const sub = u32(t, e.valueOff);
  if (sub > 0) emptyIfd(t, sub, limit);
}

/** Zero an IFD's values and entries, leaving a valid empty IFD (count 0). */
function emptyIfd(t: TiffScrub, ifdOff: number, limit: ZeroLimit): void {
  if (t.seen.has(ifdOff)) return;
  t.seen.add(ifdOff);
  const { entries } = readIfd(t, ifdOff);
  for (const e of entries) {
    // Nested IFDs (interop inside EXIF) are emptied too.
    if (SUB_IFD_TAGS.has(e.tag)) emptySubIfd(t, e, limit);
    zeroValue(t, e, limit);
  }
  // Entries are zeroed only after every value checked out, so a refusal above
  // leaves no half-emptied directory.
  for (const e of entries) t.buf.fill(0, t.start + e.pos, t.start + e.pos + 12);
  // count 0; the 4-byte next-IFD pointer that now follows is already zeroed
  // (it was the first entry's bytes) or keeps the old value for an n=0 IFD.
  const at = t.start + ifdOff;
  t.buf.fill(0, at, at + 2 + 4);
}

/** GeoTIFF georeferencing: zero the value, keep the (now empty) tag. */
function zeroGeoTiff(t: TiffScrub, e: Entry): void {
  if (e.size <= 4) t.buf.fill(0, t.start + e.pos + 8, t.start + e.pos + 12);
  else zeroValue(t, e, GEOTIFF_LIMIT);
}

function scrubEntry(t: TiffScrub, e: Entry): void {
  const scrubBlock = BLOCK_SCRUBBERS.get(e.tag);
  if (e.tag === TAG_GPS_IFD) emptySubIfd(t, e, GPS_LIMIT);
  else if (GEOTIFF_TAGS.has(e.tag)) zeroGeoTiff(t, e);
  else if (scrubBlock) {
    const start = t.start + e.valueOff;
    if (valueInRange(t, e)) scrubBlock({ buf: t.buf, start, end: start + e.size }, t.mode);
  } else if (t.mode === "all") blankOwner(t, e);
}

/** "all" mode: empty the EXIF directory and blank the named text fields. */
function blankOwner(t: TiffScrub, e: Entry): void {
  if (e.tag === TAG_EXIF_IFD) emptySubIfd(t, e, EXIF_LIMIT);
  else if (ALL_MODE_BLANK_TAGS.has(e.tag)) zeroValue(t, e, TEXT_LIMIT);
}

/** The offset of every page, in order. */
function pageChain(t: Tiff): number[] {
  const pages = new Set<number>();
  for (let ifd = u32(t, 4); ifd !== 0; ifd = readIfd(t, ifd).next) {
    need(!pages.has(ifd), "EXIF directory loop");
    need(
      pages.size < MAX_TIFF_PAGES,
      `TIFF has more than ${MAX_TIFF_PAGES} pages; the rest can't be checked for location data`,
    );
    pages.add(ifd);
  }
  return [...pages];
}

export function isTiff(b: Buffer): boolean {
  return isTiffHeader(b, 0) || isBigTiff(b);
}

/** A whole .tif (or .dng and other TIFF-based raws), edited in place in both modes. */
export function stripTiff(b: Buffer, mode: StripMode): Buffer {
  need(!isBigTiff(b), "BigTIFF files are not supported");
  scrubTiff({ buf: b, start: 0, end: b.length }, mode);
  return b;
}

/**
 * Scrub a TIFF structure (an EXIF blob or a whole .tif file) in place, walking
 * every IFD in the chain. Image-structure tags are never touched; "all" mode
 * only blanks the named text fields and empties the EXIF sub-IFD.
 */
export function scrubTiff(span: Span, mode: StripMode): void {
  need(isTiffHeader(span.buf, span.start), "EXIF block has no TIFF header");
  const tiff = openTiff(span);
  // Walk the whole page chain first, so a file with too many pages stops the
  // build before anything is written.
  const pages = pageChain(tiff);
  const t: TiffScrub = { ...tiff, mode, keep: protectedRanges(tiff, pages), seen: new Set(pages) };
  for (const page of pages) {
    for (const e of readIfd(t, page).entries) scrubEntry(t, e);
  }
}

/**
 * Location scrub with a safety net: if the EXIF block is malformed, blank the
 * whole block rather than risk leaving a GPS IFD behind. Readers then see an
 * unreadable EXIF and ignore it (Orientation is lost for that file only).
 * `block` is what to blank when the TIFF is only part of it.
 */
export function scrubExifBlob(span: Span, mode: StripMode, block = span): void {
  try {
    scrubTiff(span, mode);
  } catch (err) {
    if (!(err instanceof StripError)) throw err;
    block.buf.fill(0, block.start, block.end);
  }
}

// ---------------------------------------------------------------- Orientation

/** Orientation (1..8) from an EXIF/TIFF blob, or 1 if absent/unreadable. */
export function readOrientation(span: Span): number {
  try {
    if (!isTiffHeader(span.buf, span.start)) return 1;
    const t = openTiff(span);
    const e = readIfd(t, u32(t, 4)).entries.find((x) => x.tag === TAG_ORIENTATION && x.type === 3);
    if (!e) return 1;
    const v = u16(t, e.valueOff);
    return v >= 1 && v <= 8 ? v : 1;
  } catch {
    return 1;
  }
}

/** A 26-byte big-endian TIFF holding only IFD0 Orientation. */
export function minimalOrientationTiff(orientation: number): Buffer {
  const b = Buffer.alloc(26);
  b.write("MM", 0, "latin1");
  b.writeUInt16BE(42, 2);
  b.writeUInt32BE(8, 4);
  b.writeUInt16BE(1, 8); // one entry
  b.writeUInt16BE(TAG_ORIENTATION, 10);
  b.writeUInt16BE(3, 12); // SHORT
  b.writeUInt32BE(1, 14);
  b.writeUInt16BE(orientation, 18);
  b.writeUInt32BE(0, 22); // no next IFD
  return b;
}

// ----------------------------------------------------------------- IPTC / 8BIM

/** IPTC IIM record-2 datasets that name a place. */
const IPTC_LOCATION_DATASETS = new Set([26, 27, 90, 92, 95, 100, 101]);

/** Record 2 holds the caption fields; "all" mode blanks each one but its version (dataset 0). */
function blanksDataset(record: number, dataset: number, mode: StripMode): boolean {
  return record === 2 && (mode === "all" ? dataset !== 0 : IPTC_LOCATION_DATASETS.has(dataset));
}

/** Blank location datasets (all record-2 values in "all" mode) in place. */
function scrubIptc({ buf, start, end }: Span, mode: StripMode): void {
  let p = start;
  while (p + 5 <= end && buf[p] === 0x1c) {
    let len = buf.readUInt16BE(p + 3);
    let data = p + 5;
    if (len & 0x8000) {
      // extended length: low 15 bits = number of length bytes that follow
      const nbytes = len & 0x7fff;
      if (nbytes > 4 || data + nbytes > end) return;
      len = buf.readUIntBE(data, nbytes);
      data += nbytes;
    }
    if (data + len > end) return;
    if (blanksDataset(buf.readUInt8(p + 1), buf.readUInt8(p + 2), mode)) buf.fill(0x20, data, data + len);
    p = data + len;
  }
}

/** Walk Photoshop image resources ("8BIM" blocks) and scrub the ones that hold metadata. */
export function scrub8bim({ buf, start, end }: Span, mode: StripMode): void {
  let p = start;
  while (p + 12 <= end && startsWithAscii(buf, p, "8BIM")) {
    const nameLen = buf.readUInt8(p + 6);
    const q = p + 7 + nameLen + ((nameLen + 1) % 2); // pascal string padded to even length
    if (q + 4 > end) return;
    const size = buf.readUInt32BE(q);
    const data = q + 4;
    if (data + size > end) return;
    scrubResource(buf.readUInt16BE(p + 4), { buf, start: data, end: data + size }, mode);
    p = data + size + (size % 2);
  }
}

function scrubResource(id: number, data: Span, mode: StripMode): void {
  if (id === 0x0404) scrubIptc(data, mode);
  else if (id === 0x0424) scrubXmp(data, mode);
  else if (id === 0x0422 || id === 0x0423) {
    if (mode === "all") data.buf.fill(0, data.start, data.end);
    else if (isTiffHeader(data.buf, data.start)) scrubExifBlob(data, mode);
  }
}
