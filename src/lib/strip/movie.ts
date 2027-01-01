/** Motion photos: a QuickTime/MP4 movie appended after a JPEG. */
import { need } from "./bytes.ts";
import type { Span } from "./bytes.ts";
import { boxes, readBox } from "./boxes.ts";
import type { Box } from "./boxes.ts";

/** Boxes walked into when looking for location metadata in a movie. */
const MOVIE_CONTAINERS = new Set(["moov", "trak", "udta", "mdia", "minf", "meta", "edts"]);
const QT_LOCATION_KEY = "com.apple.quicktime.location";

/** True when `at` starts a plausible box (size fits, printable type). */
function looksLikeBox(b: Buffer, at: number, end: number): boolean {
  if (at + 8 > end) return false;
  const size = b.readUInt32BE(at);
  return size >= 8 && at + size <= end && /^[\x20-\x7e\xa9]{4}$/.test(b.toString("latin1", at + 4, at + 8));
}

/**
 * When the bytes from `from` on hold an ISO-BMFF `ftyp`, walk the movie's
 * metadata boxes and blank, at the same length, every `©xyz` payload (ISO 6709
 * position) and the values of `com.apple.quicktime.location*` keys. Everything
 * else stays byte for byte.
 */
export function scrubTrailerMovie(b: Buffer, from: number): void {
  for (let i = b.indexOf("ftyp", from, "latin1"); i >= 0; i = b.indexOf("ftyp", i + 4, "latin1")) {
    if (i - 4 < from || !looksLikeBox(b, i - 4, b.length)) continue;
    scrubMovieBoxes({ buf: b, start: i - 4, end: b.length }, 0);
    return;
  }
}

/** Unlike boxes(): at the top level a movie cut short in its media data just ends the list. */
function listMovieBoxes({ buf, start, end }: Span, depth: number): Box[] {
  const list: Box[] = [];
  for (let p = start; p + 8 <= end; ) {
    const box = readBox(buf, p, end);
    if (box.end < box.dataStart || box.end > end) {
      need(depth === 0, `motion photo movie: box ${JSON.stringify(box.type)} runs past its parent`);
      break;
    }
    list.push(box);
    p = box.end;
  }
  return list;
}

/** What a container holds. ISO `meta` is a FullBox (4 bytes of version/flags); QuickTime's is not. */
function contents(b: Buffer, k: Box): Span {
  const isFullBox = k.type === "meta" && !looksLikeBox(b, k.dataStart, k.end);
  return { buf: b, start: isFullBox ? k.dataStart + 4 : k.dataStart, end: k.end };
}

function scrubMovieBoxes(span: Span, depth: number): void {
  const b = span.buf;
  let keyNames: string[] = [];
  for (const k of listMovieBoxes(span, depth)) {
    if (k.type === "\xa9xyz") {
      // QuickTime text atom: u16 length, u16 language, then the position text.
      b.fill(0x20, Math.min(k.dataStart + 4, k.end), k.end);
    } else if (k.type === "keys") {
      keyNames = readKeyNames(b, k);
    } else if (k.type === "ilst") {
      scrubItemList(b, k, keyNames);
    } else if (MOVIE_CONTAINERS.has(k.type) && depth < 8) {
      scrubMovieBoxes(contents(b, k), depth + 1);
    }
  }
}

/** Key names of a QuickTime `keys` box, in order (item index i+1). */
function readKeyNames(b: Buffer, k: Box): string[] {
  need(k.dataStart + 8 <= k.end, "motion photo movie: keys box is truncated");
  const n = b.readUInt32BE(k.dataStart + 4);
  const names: string[] = [];
  let q = k.dataStart + 8;
  for (let i = 0; i < n; i++) {
    need(q + 8 <= k.end, "motion photo movie: keys box is truncated");
    const size = b.readUInt32BE(q);
    need(size >= 8 && q + size <= k.end, "motion photo movie: keys entry runs past its box");
    names.push(b.toString("latin1", q + 8, q + size));
    q += size;
  }
  return names;
}

/** Blank the `data` values of ilst items that hold a location. */
function scrubItemList(b: Buffer, ilst: Box, keyNames: string[]): void {
  for (const item of boxes({ buf: b, start: ilst.dataStart, end: ilst.end })) {
    const name = keyNames[b.readUInt32BE(item.start + 4) - 1] ?? "";
    if (name.startsWith(QT_LOCATION_KEY) || item.type === "\xa9xyz") blankItemValues(b, item);
  }
}

function blankItemValues(b: Buffer, item: Box): void {
  for (const d of boxes({ buf: b, start: item.dataStart, end: item.end })) {
    if (d.type !== "data" || d.dataStart + 8 > d.end) continue;
    const textual = b.readUInt32BE(d.dataStart) === 1; // well-known type 1 = UTF-8
    b.fill(textual ? 0x20 : 0, d.dataStart + 8, d.end);
  }
}
