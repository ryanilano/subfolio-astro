/** What each detail page shows: one variant per view, holding only what that view prints. */
import { join, resolve } from "node:path";
import { loadFileKinds } from "../loaders/filekinds.ts";
import { asNumber, asString, readTextOrEmpty, readYaml } from "../loaders/yaml.ts";
import { contentDir } from "./cachePaths.ts";
import { facts, type FileFacts } from "./fileFacts.ts";
import { t } from "./i18n.ts";
import { imageMetaFor, type ImageMeta } from "./imageMeta.ts";
import { sizeAttrs } from "./imgSize.ts";
import { renderText } from "./renderText.ts";
import { assetUrl, type DetailItem } from "./routing.ts";
import { rssItemsFor, type RssItem } from "./rssFeed.ts";
import { defaultOptions, siteConfig } from "./site.ts";
import { textRenderer } from "./textRendering.ts";

interface Box {
  href: string;
  name: string;
  isNew: boolean;
  icon: string;
  /** Label and value, in order. */
  rows: [string, string][];
}

interface DownloadView extends Box {
  view: "download";
  extension: string;
  comment: string;
  instructions: string;
  button: string;
}

type Detail =
  | DownloadView
  | (Box & { view: "link"; button: string | null })
  | {
      view: "img";
      src: string;
      alt: string;
      size: { width?: number; height?: number };
      frame: "shadow" | "browser" | null;
      box: DownloadView;
    }
  | { view: "txt"; html: string; info: DownloadView | null }
  | { view: "rss"; items: RssItem[] }
  | { view: "media"; tag: "audio" | "video"; url: string; name: string; info: DownloadView | null };

export type FileViewData<View extends Detail["view"] = Detail["view"]> = Extract<Detail, { view: View }>;

const contentRoot = contentDir();
const kinds = loadFileKinds(resolve("./config/filekinds.yml"));

/** The kind row, then date and size for the views that print them. */
function kindRows(kind: string, file: FileFacts | null): Box["rows"] {
  const row: Box["rows"] = [[t("kind"), kind]];
  return file ? [...row, [t("lastmodified"), file.date], [t("size"), file.size]] : row;
}

/** The box for a file to download; an .oplx offers the zip made by scripts/gen-oplx.mjs. */
function downloadView(item: DetailItem, rel: string): DownloadView {
  const file = facts(join(contentRoot, rel));
  const [path, button, dated] =
    item.kind === "oplx" ? [`${rel}.zip`, t("downloadzip"), null] : [rel, t("downloadfile"), file];
  const comment = item.comment ?? "";
  return {
    view: "download",
    href: assetUrl(path),
    name: item.displayName,
    isNew: file.isNew,
    icon: item.icon,
    extension: item.ext.length > 6 ? item.ext.slice(0, 3) : item.ext,
    rows: kindRows(item.display, dated),
    comment: comment === "—" ? "" : comment,
    instructions: kinds.find(({ kind }) => kind === item.kind)?.instructions ?? "",
    button,
  };
}

const infoBox = (item: DetailItem, rel: string) => (defaultOptions.display_info ? downloadView(item, rel) : null);

/** The box for something to open instead of download. Its comment row stays when empty, as in PHP. */
function linkView(item: DetailItem, rel: string): Detail {
  const file = facts(join(contentRoot, rel));
  const [button, dated] = item.kind === "site" ? [t("viewsite"), file] : [null, null];
  return {
    view: "link",
    href: assetUrl(rel),
    name: item.displayName,
    isNew: file.isNew,
    icon: item.icon,
    rows: [...kindRows(item.display, dated), [t("comment"), item.comment ?? ""]],
    button,
  };
}

function frameOf({ hasShadow, hasBrowser }: ImageMeta): FileViewData<"img">["frame"] {
  if (hasShadow) return "shadow";
  return hasBrowser ? "browser" : null;
}

async function imageView(item: DetailItem, rel: string): Promise<Detail> {
  const box = downloadView(item, rel);
  if (facts(join(contentRoot, rel)).bytes > siteConfig.display_max_filesize * 1024 * 1024) return box;
  const meta = await imageMetaFor(rel);
  const frame = frameOf(meta);
  // A bare @2x image shows at half size; a framed one keeps its full size.
  const scale = meta.isRetina && frame === null ? 2 : 1;
  const size = sizeAttrs(meta.width / scale, meta.height / scale);
  return { view: "img", src: assetUrl(rel), alt: item.alt ?? "", size, frame, box };
}

function textView(item: DetailItem, rel: string): Detail {
  const html = renderText(readTextOrEmpty(join(contentRoot, rel)), textRenderer);
  return { view: "txt", html, info: infoBox(item, rel) };
}

function feedView(_: DetailItem, rel: string): Detail {
  const feed = readYaml(join(contentRoot, rel));
  return { view: "rss", items: rssItemsFor(asString(feed.feedurl) ?? "", asNumber(feed.count, 10)) };
}

const mediaView = (tag: "audio" | "video") => (item: DetailItem, rel: string): Detail =>
  ({ view: "media", tag, url: assetUrl(rel), name: item.displayName, info: infoBox(item, rel) });

/** By filekinds.yml kind. Any other kind gets the download box. */
const VIEWS = new Map<string, (item: DetailItem, rel: string) => Detail | Promise<Detail>>([
  ["img", imageView],
  ["txt", textView],
  ["rss", feedView],
  ["snd", mediaView("audio")],
  ["vid", mediaView("video")],
  ["site", linkView],
  ["link", linkView],
  ["webloc", linkView],
]);

export async function buildDetail(item: DetailItem, rel: string): Promise<Detail> {
  return (VIEWS.get(item.kind) ?? downloadView)(item, rel);
}
