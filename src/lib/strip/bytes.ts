/** What every format shares: byte ranges, the error that stops the build, and the unreadable-tail check. */

export type StripMode = "location" | "all";

export class StripError extends Error {}

export function need(cond: boolean, msg: string): asserts cond {
  if (!cond) throw new StripError(msg);
}

/**
 * Bytes [start, end) of a file. Not a subarray: `start` may lie past `end` in
 * a damaged file, and a clamped view would hide that from the checks.
 */
export interface Span {
  buf: Buffer;
  start: number;
  end: number;
}

export const EXIF_SIG = "Exif\0\0";

export function startsWithAscii(buf: Buffer, at: number, s: string): boolean {
  if (at < 0 || at + s.length > buf.length) return false;
  return buf.toString("latin1", at, at + s.length) === s;
}

/** Byte patterns that mean "metadata lives here" in any container. */
const METADATA_SIGNATURES = [
  "Exif\0\0", "II*\0", "MM\0*", "<x:xmpmeta", "<rdf:RDF", "xpacket", "8BIM",
];

/** The first metadata signature found in `bytes`, if any. `extra` adds container-specific names. */
export function findMetadata(bytes: Buffer, extra: string[] = []): string | undefined {
  return [...METADATA_SIGNATURES, ...extra].find((sig) => bytes.includes(sig, 0, "latin1"));
}

/**
 * A file cut short or damaged is published from the point parsing stopped
 * only when the unparsed rest holds no metadata. A corrupt length field can
 * make a later EXIF/XMP block look like part of the "cut off" tail; that must
 * stop the build, not ship unscrubbed.
 */
export function needCleanTail(tail: Buffer, what: string, extra: string[] = []): void {
  const sig = findMetadata(tail, extra);
  need(
    sig === undefined,
    `${what} is cut short or damaged, and the unreadable rest holds metadata (${JSON.stringify(sig)})`,
  );
}
