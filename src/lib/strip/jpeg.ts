import { EXIF_SIG, findMetadata, need, needCleanTail, startsWithAscii } from "./bytes.ts";
import type { StripMode } from "./bytes.ts";
import { minimalOrientationTiff, readOrientation, scrub8bim, scrubExifBlob } from "./exif.ts";
import { scrubTrailerMovie } from "./movie.ts";
import { scrubXmp } from "./xmp.ts";

const XMP_SIG = "http://ns.adobe.com/xap/1.0/\0";
const XMP_EXT_SIG = "http://ns.adobe.com/xmp/extension/\0";
const PHOTOSHOP_SIG = "Photoshop 3.0\0";

export function isJpeg(b: Buffer): boolean {
  return b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
}

// -------------------------------------------------------------------- parsing

interface Seg {
  marker: number;
  start: number; // offset of 0xFF
  dataStart: number; // after the 2-byte length
  end: number; // exclusive
}

interface ParsedJpeg {
  segs: Seg[];
  /** Offset just past EOI; the file length when the file is cut short. */
  eoiEnd: number;
  /**
   * Where segment structure was lost after the first scan (garbage where a
   * marker should be). Bytes from here on are treated like a trailer.
   */
  lostAt: number | null;
}

/** What comes next: a marker, or the last of the segments (`lostAt` as in ParsedJpeg). */
type Next = { is: "marker"; marker: number; start: number } | { is: "stop"; lostAt: number | null };

/** APPn and COM: the segments that can hold metadata. */
const isMetaMarker = (m: number) => (m >= 0xe0 && m <= 0xef) || m === 0xfe;
const isRestart = (m: number) => m >= 0xd0 && m <= 0xd7;
/** Markers with no length field after them. */
const isStandalone = (m: number) => isRestart(m) || m === 0x01;

function findMarker(b: Buffer, from: number, sawScan: boolean): Next {
  let p = from;
  if (p < b.length && b[p] !== 0xff) {
    if (sawScan) return { is: "stop", lostAt: p };
    // Stray bytes between header segments ("extraneous bytes before marker"):
    // libjpeg skips to the next 0xFF and decodes the file, so do the same, as
    // long as the skipped bytes can't hide metadata.
    const next = b.indexOf(0xff, p);
    p = next === -1 ? b.length : next;
    need(
      findMetadata(b.subarray(from, p)) === undefined,
      "JPEG segment structure is corrupt before the image data, and the skipped bytes hold metadata",
    );
  }
  while (p < b.length && b[p] === 0xff) p++; // fill bytes
  if (p >= b.length) return { is: "stop", lostAt: null };
  return { is: "marker", marker: b.readUInt8(p), start: p - 1 };
}

/** The segment whose marker starts at `start`; null when the file is cut off inside it. */
function readSegment(b: Buffer, marker: number, start: number): Seg | null {
  const p = start + 2;
  const len = p + 2 <= b.length ? b.readUInt16BE(p) : -1;
  if (len >= 2 && p + len <= b.length) return { marker, start, dataStart: p + 2, end: p + len };
  need(!isMetaMarker(marker), `JPEG metadata segment (marker ${marker.toString(16)}) runs past the end of the file`);
  need(len === -1 || len >= 2, "JPEG segment structure is corrupt");
  needCleanTail(b.subarray(p), "JPEG");
  return null;
}

/** End of entropy-coded data: the next marker that is not a stuffed 0x00, a fill byte or RSTn. */
function scanEnd(b: Buffer, from: number): number {
  for (let p = from; p + 1 < b.length; p++) {
    if (b[p] !== 0xff) continue;
    const m = b.readUInt8(p + 1);
    if (m !== 0x00 && m !== 0xff && !isRestart(m)) return p;
  }
  return b.length;
}

/**
 * Parse JPEG segments up to EOI. Entropy-coded data after each SOS is skipped
 * by scanning for the next real marker (handles progressive files).
 *
 * A file cut short (no EOI, scan data running to the end, a non-metadata
 * segment cut off) parses as far as it goes: metadata always comes before the
 * scan, so what is there gets scrubbed. Throws only when a metadata segment
 * (APPn, COM) is itself cut off, or the structure is broken before any scan.
 */
function parseJpeg(b: Buffer, from: number): ParsedJpeg {
  need(b[from] === 0xff && b[from + 1] === 0xd8, "JPEG has no start-of-image marker");
  const segs: Seg[] = [];
  let p = from + 2;
  let sawScan = false;
  for (;;) {
    const next = findMarker(b, p, sawScan);
    if (next.is === "stop") return { segs, eoiEnd: b.length, lostAt: next.lostAt };
    const { marker, start } = next;
    p = start + 2;
    if (marker === 0xd9) return { segs, eoiEnd: p, lostAt: null };
    if (isStandalone(marker)) continue;
    const seg = readSegment(b, marker, start);
    if (!seg) return { segs, eoiEnd: b.length, lostAt: null };
    segs.push(seg);
    p = seg.end;
    if (marker === 0xda) {
      sawScan = true;
      p = scanEnd(b, p);
    }
  }
}

type SegKind = "exif" | "xmp" | "xmpext" | "xmploose" | "photoshop" | "other";

function segKind(b: Buffer, s: Seg): SegKind {
  if (s.marker === 0xe1) return app1Kind(b, s);
  return s.marker === 0xed && startsWithAscii(b, s.dataStart, PHOTOSHOP_SIG) ? "photoshop" : "other";
}

function app1Kind(b: Buffer, s: Seg): SegKind {
  if (startsWithAscii(b, s.dataStart, EXIF_SIG)) return "exif";
  if (startsWithAscii(b, s.dataStart, XMP_SIG)) return "xmp";
  if (startsWithAscii(b, s.dataStart, XMP_EXT_SIG)) return "xmpext";
  // Not a signature we know, but it holds an XMP packet (a damaged or variant
  // namespace string): scrub it as XMP rather than skip it.
  const body = b.subarray(s.dataStart, s.end);
  const holdsXmp = body.includes("<x:xmpmeta", 0, "latin1") || body.includes("<rdf:RDF", 0, "latin1");
  return holdsXmp ? "xmploose" : "other";
}

// -------------------------------------------------------------- location mode

function scrubSegment(b: Buffer, s: Seg): void {
  const after = (sig: string) => ({ buf: b, start: s.dataStart + sig.length, end: s.end });
  switch (segKind(b, s)) {
    case "exif":
      scrubExifBlob(after(EXIF_SIG), "location");
      return;
    case "xmp":
      scrubXmp(after(XMP_SIG), "location");
      return;
    case "xmploose":
      scrubXmp(after(""), "location");
      return;
    case "photoshop":
      scrub8bim(after(PHOTOSHOP_SIG), "location");
      return;
    case "xmpext": // split across segments: scrubExtendedXmp
    case "other":
      return;
  }
}

/** Extended XMP is split across segments; reassemble per GUID, scrub, write back. */
function scrubExtendedXmp(b: Buffer, segs: Seg[]): void {
  const parts = segs.flatMap((s) => {
    const h = s.dataStart + XMP_EXT_SIG.length; // then GUID(32) full length(4) offset(4) text
    if (segKind(b, s) !== "xmpext" || h + 40 > s.end) return [];
    return [{ guid: b.toString("latin1", h, h + 32), offset: b.readUInt32BE(h + 36), text: b.subarray(h + 40, s.end) }];
  });
  for (const packet of Map.groupBy(parts, (x) => x.guid).values()) {
    packet.sort((x, y) => x.offset - y.offset);
    const whole = Buffer.concat(packet.map((x) => x.text));
    scrubXmp({ buf: whole, start: 0, end: whole.length }, "location");
    let from = 0;
    for (const { text } of packet) from += whole.copy(text, 0, from, from + text.length);
  }
}

/** In-place location scrub of one JPEG's metadata segments. */
function scrubSegments(b: Buffer, segs: Seg[]): void {
  for (const s of segs) scrubSegment(b, s);
  scrubExtendedXmp(b, segs);
}

/** Scrub any EXIF/XMP APP1 found by signature (requires FFE1 + length), where parsing can't reach. */
function scrubStrayApp1(b: Buffer, from: number): void {
  for (const sig of [EXIF_SIG, XMP_SIG]) {
    for (let i = b.indexOf(sig, from, "latin1"); i >= 0; i = b.indexOf(sig, i + sig.length, "latin1")) {
      if (i < 4 || b[i - 4] !== 0xff || b[i - 3] !== 0xe1) continue;
      const end = i - 2 + b.readUInt16BE(i - 2);
      if (end > b.length) continue;
      const scrub = sig === EXIF_SIG ? scrubExifBlob : scrubXmp;
      scrub({ buf: b, start: i + sig.length, end }, "location");
    }
  }
}

/**
 * Data after EOI: MPF secondary images (gain maps, depth) carry their own
 * EXIF/XMP. Scrub every embedded JPEG we can parse; never move bytes.
 */
function scrubTrailerJpegs(b: Buffer, from: number): void {
  let p = from;
  while (p + 3 < b.length) {
    const i = b.indexOf(Buffer.from([0xff, 0xd8, 0xff]), p);
    if (i < 0) break;
    try {
      const inner = parseJpeg(b, i);
      scrubSegments(b, inner.segs);
      p = inner.eoiEnd;
    } catch {
      p = i + 3; // not a whole JPEG: scrubStrayApp1 still covers it
    }
  }
}

function scrubLocation(b: Buffer): Buffer {
  const { segs, eoiEnd, lostAt } = parseJpeg(b, 0);
  scrubSegments(b, segs);
  if (lostAt !== null) scrubStrayApp1(b, lostAt); // structure lost mid-file
  scrubTrailerJpegs(b, eoiEnd);
  scrubStrayApp1(b, eoiEnd); // last line of defence for the trailer
  scrubTrailerMovie(b, eoiEnd);
  return b;
}

// ------------------------------------------------------------------- all mode

function isJfif(b: Buffer, s: Seg): boolean {
  return s.marker === 0xe0 && startsWithAscii(b, s.dataStart, "JFIF\0");
}

/** What decoding and colour need: image structure, JFIF, ICC, Adobe. */
function isNeeded(b: Buffer, s: Seg): boolean {
  if (!isMetaMarker(s.marker) || isJfif(b, s)) return true;
  if (s.marker === 0xe2) return startsWithAscii(b, s.dataStart, "ICC_PROFILE\0");
  return s.marker === 0xee && startsWithAscii(b, s.dataStart, "Adobe");
}

/** The minimal EXIF segment for a rotated photo; nothing when it is upright. */
function orientationSegment(b: Buffer, segs: Seg[]): Buffer[] {
  const exif = segs.findLast((s) => segKind(b, s) === "exif");
  const orientation = exif ? readOrientation({ buf: b, start: exif.dataStart + EXIF_SIG.length, end: exif.end }) : 1;
  if (orientation === 1) return [];
  const tiff = minimalOrientationTiff(orientation);
  const hdr = Buffer.from([0xff, 0xe1, 0, 0]);
  hdr.writeUInt16BE(2 + EXIF_SIG.length + tiff.length, 2);
  return [hdr, Buffer.from(EXIF_SIG, "latin1"), tiff];
}

/** Keep only what isNeeded; drop the other metadata and the trailer. */
function dropMetadata(b: Buffer): Buffer {
  const { segs, eoiEnd, lostAt } = parseJpeg(b, 0);
  let exif = orientationSegment(b, segs);
  const parts: Buffer[] = [b.subarray(0, 2)];
  let cursor = 2;
  for (const s of segs) {
    // Write the minimal EXIF right after JFIF (or first, if there is no JFIF).
    if (!isJfif(b, s)) {
      parts.push(...exif);
      exif = [];
    }
    // Bytes between the previous segment end and this segment start are
    // entropy-coded scan data (after an SOS); they always stay.
    parts.push(b.subarray(cursor, s.start));
    if (isNeeded(b, s)) parts.push(b.subarray(s.start, s.end));
    cursor = s.end;
  }
  parts.push(...exif, b.subarray(cursor, eoiEnd)); // last scan data + EOI; trailer dropped
  const out = Buffer.concat(parts);
  // Structure lost mid-file: the rest is copied as is, so scrub any EXIF/XMP
  // APP1 in it by signature (the output is a prefix-preserving copy past cursor).
  if (lostAt !== null) scrubStrayApp1(out, out.length - (eoiEnd - lostAt));
  return out;
}

export function stripJpeg(b: Buffer, mode: StripMode): Buffer {
  return mode === "all" ? dropMetadata(b) : scrubLocation(b);
}
