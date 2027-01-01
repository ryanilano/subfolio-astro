import type { Span, StripMode } from "./bytes.ts";

/**
 * XMP properties that carry a place. Matched by qualified name; covers EXIF GPS
 * in XMP, DJI/drone Gps* fields, IPTC Core/Extension locations, Photoshop
 * City/State/Country, and Dublin Core coverage.
 */
const XMP_PLACE_NS: [prefix: string, uri: string, names: string][] = [
  ["photoshop", "http://ns.adobe.com/photoshop/1.0/", "City|State|Country"],
  // CreatorContactInfo and its Ci* fields hold the creator's postal address.
  [
    "Iptc4xmpCore",
    "http://iptc.org/std/Iptc4xmpCore/1.0/xmlns/",
    "Location|CountryCode|CreatorContactInfo|CiAdrExtadr|CiAdrCity|CiAdrRegion|CiAdrPcode|CiAdrCtry",
  ],
  // DJI drones write position without the GPS prefix (drone-dji:Latitude, ...).
  ["drone-dji", "http://www.dji.com/drone-dji/1.0/", "Latitude|Longitude|AbsoluteAltitude|RelativeAltitude"],
  [
    "Iptc4xmpExt",
    "http://iptc.org/std/Iptc4xmpExt/2008-02-29/",
    "LocationCreated|LocationShown|City|CountryName|CountryCode|ProvinceState|Sublocation|WorldRegion",
  ],
  ["dc", "http://purl.org/dc/elements/1.1/", "coverage"],
];
const ANY_GPS = "[A-Za-z][\\w.-]*:(?:GPS|Gps)\\w*";

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Qualified-name pattern for XMP place properties in packet `s`. A namespace is
 * matched by its URI: any prefix the packet binds to the Photoshop, IPTC or
 * Dublin Core namespace counts (`ps:City`), as well as the usual prefix.
 */
export function xmpLocationName(s: string): string {
  const bindings = [...s.matchAll(/xmlns:([A-Za-z_][\w.-]*)\s*=\s*["']([^"']*)["']/g)];
  const places = XMP_PLACE_NS.map(([usual, uri, names]) => {
    const bound = bindings.flatMap(([, prefix, boundUri]) => (prefix && boundUri === uri ? [prefix] : []));
    return `(?:${[...new Set([usual, ...bound])].map(escapeRe).join("|")}):(?:${names})`;
  });
  return `(?:${[ANY_GPS, ...places].join("|")})`;
}

function spaces(m: string): string {
  return " ".repeat(m.length);
}

/**
 * Blank location properties in an XMP packet in place (same byte length).
 * Operates on latin1, which maps bytes 1:1, so multi-byte UTF-8 survives.
 * "all" mode blanks the whole packet.
 */
export function scrubXmp({ buf, start, end }: Span, mode: StripMode): void {
  if (end <= start) return;
  if (mode === "all") {
    buf.fill(0x20, start, end);
    return;
  }
  const s = buf.toString("latin1", start, end);
  const n = xmpLocationName(s);
  const out = s
    // <name .../>  (empty element form) FIRST: otherwise the element pattern
    // reads `<name attr/>` as an opening tag and blanks through the next close.
    .replace(new RegExp(`<${n}(?:\\s[^>]*)?/>`, "g"), spaces)
    // <name ...>...</name>  (element form, incl. structs like LocationShown)
    .replace(new RegExp(`<(${n})(?:\\s[^>]*)?>[\\s\\S]*?</\\1\\s*>`, "g"), spaces)
    // name="..."  (attribute form)
    .replace(new RegExp(`\\s${n}\\s*=\\s*(?:"[^"]*"|'[^']*')`, "g"), spaces);
  if (out !== s) buf.write(out, start, end - start, "latin1");
}
