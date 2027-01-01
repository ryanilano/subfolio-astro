/** ISO-BMFF boxes: the container of HEIC/AVIF files and of the movie in a motion photo. */
import { need, needCleanTail } from "./bytes.ts";
import type { Span } from "./bytes.ts";

export interface Box {
  type: string;
  start: number;
  dataStart: number;
  end: number;
}

/**
 * Read the box header at `p`, unchecked: a bad size gives an `end` before
 * `dataStart` or past `to`. Size 0 means "to the end", size 1 a 64-bit size.
 */
export function readBox(b: Buffer, p: number, to: number): Box {
  const size = b.readUInt32BE(p);
  const type = b.toString("latin1", p + 4, p + 8);
  if (size === 1 && p + 16 <= to) {
    return { type, start: p, dataStart: p + 16, end: p + Number(b.readBigUInt64BE(p + 8)) };
  }
  return { type, start: p, dataStart: p + 8, end: size === 0 ? to : p + size };
}

/** True when a 64-bit size was announced but doesn't fit before `to`. */
function headerIsCut(b: Buffer, p: number, to: number): boolean {
  return b.readUInt32BE(p) === 1 && p + 16 > to;
}

function readCheckedBox(b: Buffer, p: number, to: number): Box {
  const box = readBox(b, p, to);
  need(!headerIsCut(b, p, to), "HEIF box header truncated");
  need(box.end >= box.dataStart && box.end <= to, `HEIF box ${box.type} runs past its parent`);
  return box;
}

/** List the boxes in a span; one that doesn't fit stops the build. */
export function boxes({ buf, start, end }: Span): Box[] {
  const out: Box[] = [];
  for (let p = start; p + 8 <= end; ) {
    const box = readCheckedBox(buf, p, end);
    out.push(box);
    p = box.end;
  }
  return out;
}

/**
 * List a file's top-level boxes. One that runs past the end, as in a file cut
 * off inside its media data, ends the list; a cut-off `meta` box still throws,
 * because it is the metadata.
 */
export function topLevelBoxes(b: Buffer): Box[] {
  const out: Box[] = [];
  for (let p = 0; p + 8 <= b.length; ) {
    const { type, end } = readBox(b, p, b.length);
    if (type !== "meta" && (headerIsCut(b, p, b.length) || end > b.length)) {
      needCleanTail(b.subarray(p + 8), "HEIF", ["meta", "iinf", "iloc"]);
      break;
    }
    const box = readCheckedBox(b, p, b.length);
    out.push(box);
    p = box.end;
  }
  return out;
}
