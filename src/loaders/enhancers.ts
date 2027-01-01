import { asNumber, asString, type Yaml } from "./yaml.ts";

/** The YAML inside each enhancer file, with the PHP engine's defaults (SPEC-conventions §3). */

const text = (v: unknown) => asString(v) || undefined;

/** `.link`: without a `url:` the file name is the address. */
export function parseLink(doc: Yaml, baseName: string) {
  return {
    url: text(doc.url) ?? `http://${baseName}`,
    target: text(doc.target) ?? "_blank",
    comment: text(doc.comment),
  };
}

export function parsePop(doc: Yaml) {
  return {
    url: text(doc.url) ?? "http://www.subfolio.com",
    name: text(doc.name) ?? "POPUP",
    style: text(doc.style) ?? "POPSCROLL",
    width: asNumber(doc.width, 800),
    height: asNumber(doc.height, 600),
    comment: text(doc.comment),
  };
}

/** `.ftr`: `link:` wins over `folder:` over `file:`. `local` is the sibling the card stands in for. */
export function parseFeature(doc: Yaml) {
  const external = text(doc.link);
  const local = external ? undefined : (text(doc.folder) ?? text(doc.file));
  const size = (v: unknown) => (v === undefined ? undefined : asNumber(v, 0));
  return {
    local,
    link: external ?? local ?? "",
    title: text(doc.title),
    description: text(doc.description),
    target: text(doc.target),
    image: text(doc.image),
    width: size(doc.width),
    height: size(doc.height),
  };
}

/** `.cut`: an external `url:`, else a `directory:` from the site root ("/...") or from this folder. */
export function parseCut(doc: Yaml, folder: string) {
  const directory = text(doc.directory) ?? "";
  const path = folder && !directory.startsWith("/") ? `${folder}/${directory}` : directory;
  return { name: text(doc.name) ?? "", url: text(doc.url) ?? path };
}

/** `.info`: a comment and alt text for the sibling it is named after. */
export function parseInfo(doc: Yaml) {
  return { comment: text(doc.comment), alt: text(doc.alt) };
}

/** A folder's own `.info`: title, description and preview image of its page. */
export function parsePageInfo(doc: Yaml) {
  return { pageTitle: text(doc.title), pageDescription: text(doc.description), pageImage: text(doc.image) };
}
