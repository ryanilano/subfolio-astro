import { need, startsWithAscii } from "./bytes.ts";
import type { StripMode } from "./bytes.ts";
import { scrubXmp } from "./xmp.ts";

export function isGif(b: Buffer): boolean {
  return b.length >= 6 && (startsWithAscii(b, 0, "GIF87a") || startsWithAscii(b, 0, "GIF89a"));
}

const XMP_EXTENSION = Buffer.from("\x21\xff\x0bXMP DataXMP", "latin1");

/**
 * GIF has no EXIF; location can only sit in an XMP application extension.
 * XMP-in-GIF stores the packet raw with a "magic trailer", so replacing packet
 * bytes with spaces keeps the file decodable.
 */
export function stripGif(b: Buffer, mode: StripMode): Buffer {
  for (let i = b.indexOf(XMP_EXTENSION); i >= 0; ) {
    const start = i + XMP_EXTENSION.length;
    const close = b.indexOf("<?xpacket end", start, "latin1");
    const endTag = close < 0 ? -1 : b.indexOf("?>", close, "latin1");
    // Without the end marker the packet's extent is unknown; don't guess.
    need(endTag >= 0, "GIF XMP packet has no <?xpacket end?> marker");
    // Scrub only inside the packet itself, never the magic trailer.
    scrubXmp({ buf: b, start, end: endTag + 2 }, "location");
    if (mode === "all") {
      const open = b.indexOf("<x:xmpmeta", start, "latin1");
      const shut = b.indexOf("</x:xmpmeta>", start, "latin1");
      if (open >= 0 && shut > open) b.fill(0x20, open, shut + 12);
    }
    i = b.indexOf(XMP_EXTENSION, endTag + 2);
  }
  return b;
}
