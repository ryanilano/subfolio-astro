import { inflateSync, deflateSync, crc32 } from "node:zlib";
import { need, needCleanTail } from "./bytes.ts";
import type { StripMode } from "./bytes.ts";
import { minimalOrientationTiff, readOrientation, scrubExifBlob } from "./exif.ts";
import { scrubXmp, xmpLocationName } from "./xmp.ts";

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
export function isPng(b: Buffer): boolean {
  return b.length >= 8 && b.subarray(0, 8).equals(PNG_SIG);
}

/** Text chunks never needed to show the image (dropped in "all" mode). */
const PNG_META_CHUNKS = new Set(["tEXt", "zTXt", "iTXt", "eXIf", "tIME"]);

/** Chunk names whose presence in an unparsed tail means unscrubbed metadata. */
const PNG_META_NAMES = ["eXIf", "tEXt", "zTXt", "iTXt"];

/** Text keyword prefixes ImageMagick and others use for EXIF/XMP/IPTC properties. */
const PNG_PROPERTY_PREFIX = /^(?:exif:|xmp:|photoshop:|Iptc4xmp|iptc:)/i;
/** Place property names, qualified (any prefix:GPS*, photoshop:City, ...) or bare. */
const PNG_PLACE_KEYWORD = new RegExp(
  `^(?:${xmpLocationName("")}|(?:GPS|Gps)\\w*|City|State|Country|CountryCode|CountryName|` +
    `Location|LocationCreated|LocationShown|ProvinceState|Sublocation|WorldRegion|coverage)$`,
);

interface PngChunk {
  type: string;
  raw: Buffer;
  data: Buffer;
}

/**
 * List the chunks. A file cut short inside a chunk that isn't metadata (usually
 * IDAT) keeps its tail as is; a cut-off text or EXIF chunk can't be scrubbed,
 * so it stops the build.
 */
function readChunks(b: Buffer): { chunks: PngChunk[]; tail: Buffer } {
  const chunks: PngChunk[] = [];
  let p = 8;
  while (p < b.length) {
    if (p + 12 > b.length) {
      needCleanTail(b.subarray(p), "PNG", PNG_META_NAMES);
      return { chunks, tail: b.subarray(p) };
    }
    const type = b.toString("latin1", p + 4, p + 8);
    const dataEnd = p + 8 + b.readUInt32BE(p);
    if (dataEnd + 4 > b.length) {
      need(!PNG_META_CHUNKS.has(type), `PNG chunk ${type} runs past the end of the file`);
      needCleanTail(b.subarray(p + 8), "PNG", PNG_META_NAMES);
      return { chunks, tail: b.subarray(p) };
    }
    chunks.push({ type, raw: b.subarray(p, dataEnd + 4), data: b.subarray(p + 8, dataEnd) });
    p = dataEnd + 4;
    if (type === "IEND") break; // bytes after IEND are dropped
  }
  return { chunks, tail: Buffer.alloc(0) };
}

function pngChunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "latin1");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)) >>> 0, 8 + data.length);
  return out;
}

function scrubLocation(b: Buffer): Buffer {
  const { chunks, tail } = readChunks(b);
  return Buffer.concat([b.subarray(0, 8), ...chunks.flatMap(scrubChunk), tail]);
}

/** What replaces a chunk in location mode; nothing when it is dropped. */
function scrubChunk({ type, raw, data }: PngChunk): Buffer[] {
  switch (type) {
    case "eXIf": {
      const copy = Buffer.from(data);
      scrubExifBlob({ buf: copy, start: 0, end: copy.length }, "location");
      return [pngChunk(type, copy)];
    }
    case "tEXt":
    case "zTXt":
    case "iTXt": {
      const keywordEnd = data.indexOf(0);
      const keyword = keywordEnd > 0 ? data.toString("latin1", 0, keywordEnd) : "";
      if (keyword === "XML:com.adobe.xmp") return [scrubXmpChunk(type, data)];
      return isMetadataKeyword(keyword) ? [] : [raw];
    }
    default:
      return [raw];
  }
}

/** True when a text chunk's keyword names metadata that can carry a place. */
function isMetadataKeyword(keyword: string): boolean {
  return (
    // ImageMagick hex dumps of EXIF/XMP/IPTC: no browser reads them, drop.
    /^Raw profile type /i.test(keyword) ||
    // ImageMagick also writes each property as its own chunk
    // (`exif:GPSLatitude`, `photoshop:City`): drop the metadata ones.
    PNG_PROPERTY_PREFIX.test(keyword) ||
    PNG_PLACE_KEYWORD.test(keyword)
  );
}

/**
 * Scrub an XMP text chunk and rebuild it. iTXt is the spec form (optionally
 * compressed); libvips and some tools write tEXt or zTXt with the same keyword.
 */
function scrubXmpChunk(type: "tEXt" | "zTXt" | "iTXt", data: Buffer): Buffer {
  let q = data.indexOf(0) + 1; // after keyword\0
  let compressed = false;
  if (type === "iTXt") {
    // compFlag compMethod lang\0 transKeyword\0 text
    compressed = data[q] === 1;
    q += 2;
    q = data.indexOf(0, q) + 1;
    q = data.indexOf(0, q) + 1;
  } else if (type === "zTXt") {
    compressed = true;
    q += 1; // compression method byte
  }
  need(q > 0 && q <= data.length, "PNG XMP chunk is malformed");
  const text = compressed ? inflateSync(data.subarray(q)) : Buffer.from(data.subarray(q));
  scrubXmp({ buf: text, start: 0, end: text.length }, "location");
  return pngChunk(type, Buffer.concat([data.subarray(0, q), compressed ? deflateSync(text) : text]));
}

/** "all" mode: drop every metadata chunk; a rotated photo gets a minimal eXIf before its first IDAT. */
function dropMetadata(b: Buffer): Buffer {
  const { chunks, tail } = readChunks(b);
  // Orientation first, so an eXIf placed after IDAT (legal) still counts.
  const exif = chunks.find((c) => c.type === "eXIf")?.data;
  const orientation = exif ? readOrientation({ buf: exif, start: 0, end: exif.length }) : 1;
  const firstIdat = chunks.find((c) => c.type === "IDAT");
  const parts: Buffer[] = [b.subarray(0, 8)];
  for (const c of chunks) {
    if (PNG_META_CHUNKS.has(c.type)) continue;
    if (c === firstIdat && orientation !== 1) parts.push(pngChunk("eXIf", minimalOrientationTiff(orientation)));
    parts.push(c.raw);
  }
  return Buffer.concat([...parts, tail]);
}

export function stripPng(b: Buffer, mode: StripMode): Buffer {
  return mode === "all" ? dropMetadata(b) : scrubLocation(b);
}
