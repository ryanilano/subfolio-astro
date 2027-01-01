import { EXIF_SIG, need, needCleanTail, startsWithAscii } from "./bytes.ts";
import type { Span, StripMode } from "./bytes.ts";
import { minimalOrientationTiff, readOrientation, scrubExifBlob } from "./exif.ts";
import { scrubXmp } from "./xmp.ts";

export function isWebp(b: Buffer): boolean {
  return b.length >= 12 && startsWithAscii(b, 0, "RIFF") && startsWithAscii(b, 8, "WEBP");
}

interface RiffChunk {
  fourcc: string;
  raw: Buffer; // header, data and padding
  data: Span;
}

function readChunks(b: Buffer): RiffChunk[] {
  const chunks: RiffChunk[] = [];
  let p = 12;
  while (p + 8 <= b.length) {
    const fourcc = b.toString("latin1", p, p + 4);
    const size = b.readUInt32LE(p + 4);
    const start = p + 8;
    if (start + size > b.length) {
      // Cut short: a metadata chunk can't be scrubbed; image data keeps its tail.
      need(fourcc !== "EXIF" && fourcc !== "XMP ", `WebP chunk ${fourcc} runs past the end of the file`);
      needCleanTail(b.subarray(start), "WebP", ["EXIF", "XMP "]);
      chunks.push({ fourcc, raw: b.subarray(p), data: { buf: b, start, end: b.length } });
      break;
    }
    const next = start + size + (size % 2);
    chunks.push({ fourcc, raw: b.subarray(p, next), data: { buf: b, start, end: start + size } });
    p = next;
  }
  need(chunks.length > 0, "WebP file has no chunks");
  return chunks;
}

/** Some writers prefix the WebP EXIF chunk with "Exif\0\0". */
function tiffSpan({ buf, start, end }: Span): Span {
  return { buf, start: startsWithAscii(buf, start, EXIF_SIG) ? start + EXIF_SIG.length : start, end };
}

function scrubLocation(b: Buffer): Buffer {
  for (const { fourcc, data } of readChunks(b)) {
    if (fourcc === "EXIF") scrubExifBlob(tiffSpan(data), "location");
    else if (fourcc === "XMP ") scrubXmp(data, "location");
  }
  return b;
}

function riffChunk(fourcc: string, data: Buffer): Buffer {
  const hdr = Buffer.alloc(8);
  hdr.write(fourcc, 0, "latin1");
  hdr.writeUInt32LE(data.length, 4);
  return Buffer.concat([hdr, data]);
}

/** "all" mode: drop EXIF and XMP; a rotated photo gets a minimal EXIF back. */
function dropMetadata(b: Buffer): Buffer {
  const chunks = readChunks(b);
  const exif = chunks.findLast((c) => c.fourcc === "EXIF");
  const orientation = exif ? readOrientation(tiffSpan(exif.data)) : 1;
  const kept = chunks.filter((c) => c.fourcc !== "EXIF" && c.fourcc !== "XMP ");
  const parts = kept.map((c) => c.raw);
  const vp8x = kept.find((c) => c.fourcc === "VP8X")?.raw;
  if (vp8x) {
    const rotated = orientation !== 1;
    const flags = vp8x[8]; // undefined in an empty chunk: nothing to clear
    if (flags !== undefined) vp8x[8] = (flags & ~0x0c) | (rotated ? 0x08 : 0); // EXIF is 0x08, XMP 0x04
    if (rotated) parts.push(riffChunk("EXIF", minimalOrientationTiff(orientation))); // after image data per spec
  }
  return riffChunk("RIFF", Buffer.concat([Buffer.from("WEBP", "latin1"), ...parts]));
}

export function stripWebp(b: Buffer, mode: StripMode): Buffer {
  return mode === "all" ? dropMetadata(b) : scrubLocation(b);
}
