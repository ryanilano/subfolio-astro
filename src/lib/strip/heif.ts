/** AVIF and HEIC: metadata sits in items that `iinf` names and `iloc` locates. */
import { need, startsWithAscii } from "./bytes.ts";
import type { Span, StripMode } from "./bytes.ts";
import { boxes, topLevelBoxes } from "./boxes.ts";
import type { Box } from "./boxes.ts";
import { scrubExifBlob, scrubTiff } from "./exif.ts";
import { scrubXmp } from "./xmp.ts";

export function isIsoBmff(b: Buffer): boolean {
  if (b.length < 12 || !startsWithAscii(b, 4, "ftyp")) return false;
  const brands = b.toString("latin1", 8, Math.min(b.length, b.readUInt32BE(0)));
  return /avif|avis|heic|heix|heim|heis|hevc|hevx|mif1|msf1|miaf/.test(brands);
}

type MetadataKind = "exif" | "xmp";
interface Item {
  id: number;
  kind: MetadataKind;
}

/** NUL-terminated string inside a box; `next` is the offset after the NUL. */
function readCString(b: Buffer, at: number, end: number): { text: string; next: number } {
  if (at >= end) return { text: "", next: end };
  const z = b.indexOf(0, at);
  const stop = z < 0 || z >= end ? end : z;
  return { text: b.toString("latin1", at, stop), next: stop + 1 };
}

/** True when the item whose name starts at `at` is an XMP packet. */
function isXmpItem(b: Buffer, at: number, end: number): boolean {
  const name = readCString(b, at, end);
  const contentType = readCString(b, name.next, end);
  if (contentType.text !== "application/rdf+xml") return false;
  const encoding = readCString(b, contentType.next, end).text;
  need(encoding === "", `HEIF XMP item is ${encoding}-encoded, which can't be scrubbed in place`);
  return true;
}

/** The EXIF or XMP item an `infe` box describes; null for any other item. */
function readItemInfo(b: Buffer, { dataStart, end }: Box): Item | null {
  const q = dataStart + 4;
  need(q + 4 <= end, "HEIF item info entry is truncated");
  const version = b.readUInt8(dataStart);
  if (version <= 1) {
    // Versions 0 and 1: item_ID(16) protection(16) name content_type [encoding]
    return isXmpItem(b, q + 4, end) ? { id: b.readUInt16BE(q), kind: "xmp" } : null;
  }
  need(version <= 3, `HEIF item info entry version ${version} is not supported`);
  const idSize = version === 2 ? 2 : 4;
  const id = b.readUIntBE(q, idSize);
  const typeAt = q + idSize + 2; // after the protection index
  const type = b.toString("latin1", typeAt, typeAt + 4);
  if (type === "Exif") return { id, kind: "exif" };
  return type === "mime" && isXmpItem(b, typeAt + 4, end) ? { id, kind: "xmp" } : null;
}

/** item_ID -> what it holds, for the EXIF and XMP items. */
function metadataItems(b: Buffer, iinf: Box): Map<number, MetadataKind> {
  const countSize = b[iinf.dataStart] === 0 ? 2 : 4;
  const entries = boxes({ buf: b, start: iinf.dataStart + 4 + countSize, end: iinf.end });
  const items = new Map<number, MetadataKind>();
  for (const infe of entries) {
    const item = infe.type === "infe" ? readItemInfo(b, infe) : null;
    if (item) items.set(item.id, item.kind);
  }
  return items;
}

/** Reads big-endian numbers one after another. */
class Cursor {
  readonly #b: Buffer;
  at: number;
  constructor(b: Buffer, at: number) {
    this.#b = b;
    this.at = at;
  }
  uint(size: number): number {
    const at = this.at;
    this.at += size;
    if (size === 0) return 0;
    return size === 8 ? Number(this.#b.readBigUInt64BE(at)) : this.#b.readUIntBE(at, size);
  }
}

/** Field widths an `iloc` box declares for itself, in bytes. */
interface LocationLayout {
  id: number;
  offset: number;
  length: number;
  base: number;
  /** null: this version has no construction method and no extent index. */
  index: number | null;
}

interface ItemLocation {
  id: number;
  method: number;
  extents: { at: number; length: number }[];
}

function readLayout(b: Buffer, at: number): LocationLayout {
  const version = b[at];
  // Past the end of the file these read as 0; the item count after them then throws.
  const sizes = b[at + 4] ?? 0;
  const baseAndIndex = b[at + 5] ?? 0;
  return {
    id: version === 0 || version === 1 ? 2 : 4,
    offset: sizes >> 4,
    length: sizes & 0x0f,
    base: baseAndIndex >> 4,
    index: version === 1 || version === 2 ? baseAndIndex & 0x0f : null,
  };
}

function readLocation(c: Cursor, layout: LocationLayout): ItemLocation {
  const id = c.uint(layout.id);
  const method = layout.index === null ? 0 : c.uint(2) & 0x0f;
  c.at += 2; // data_reference_index
  const base = c.uint(layout.base);
  const count = c.uint(2);
  const extents: ItemLocation["extents"] = [];
  for (let i = 0; i < count; i++) {
    c.at += layout.index ?? 0;
    const offset = c.uint(layout.offset);
    extents.push({ at: base + offset, length: c.uint(layout.length) });
  }
  return { id, method, extents };
}

/** Where a metadata item's bytes lie; stops the build when they aren't one plain run in this file. */
function itemSpan(b: Buffer, { method, extents }: ItemLocation): Span {
  need(method === 0, "HEIF metadata stored in an unsupported way (construction method)");
  const [extent] = extents;
  need(extent !== undefined && extents.length === 1, "HEIF metadata split across extents is not supported");
  const start = extent.at;
  const end = start + (extent.length === 0 ? b.length - start : extent.length);
  need(end <= b.length, "HEIF metadata item runs past the end of the file");
  return { buf: b, start, end };
}

/** An Exif item: u32 offset to the TIFF header, then (usually "Exif\0\0") TIFF. */
function scrubExifItem({ buf, start, end }: Span, mode: StripMode): void {
  const tiff = { buf, start: start + 4 + buf.readUInt32BE(start), end };
  // "all" also empties the EXIF sub-IFD; a bad block stops the build.
  if (mode === "all") scrubTiff(tiff, mode);
  // A wrong offset can leave the GPS before the place it points to, so a bad block costs the whole item.
  else scrubExifBlob(tiff, mode, { buf, start, end });
}

function scrubItems(b: Buffer, mode: StripMode): void {
  const meta = topLevelBoxes(b).find((x) => x.type === "meta");
  if (!meta) return; // no item metadata at all
  const kids = boxes({ buf: b, start: meta.dataStart + 4, end: meta.end }); // meta is a FullBox
  const iinf = kids.find((x) => x.type === "iinf");
  const iloc = kids.find((x) => x.type === "iloc");
  if (!iinf || !iloc) return;
  const wanted = metadataItems(b, iinf);
  if (wanted.size === 0) return;

  const layout = readLayout(b, iloc.dataStart);
  const c = new Cursor(b, iloc.dataStart + 6);
  const count = c.uint(layout.id); // the item count is as wide as an item_ID
  for (let i = 0; i < count; i++) {
    const location = readLocation(c, layout);
    const kind = wanted.get(location.id);
    if (!kind) continue;
    const scrub = kind === "xmp" ? scrubXmp : scrubExifItem;
    scrub(itemSpan(b, location), mode);
  }
}

export function stripHeif(b: Buffer, mode: StripMode): Buffer {
  scrubItems(b, mode);
  return b;
}
