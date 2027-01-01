/**
 * URLs and the route plan: which page every folder and file gets. Ports the path
 * resolution of Filebrowser_Controller::index() and the URL builders of
 * Filebrowser.php. PHP's two URL spaces are both kept:
 *   /<path>            HTML listing and detail pages
 *   /directory/<path>  raw file bytes
 */
import { displayName, fileHasPage } from "../loaders/conventions.ts";
import type { FolderEntry, ChildFile } from "../loaders/schema.ts";

export interface Crumb {
  name: string;
  /** "" on the last crumb: the current page is not a link. */
  url: string;
}

interface SiblingNav {
  prevLink: string | null;
  nextLink: string | null;
}

type Nav = SiblingNav & { breadcrumb: Crumb[] };

/** What a detail page knows of its file, or of the .site/.oplx folder it shows as one. */
export type DetailItem = Pick<ChildFile, "displayName" | "ext" | "kind" | "icon" | "display" | "comment" | "alt">;

export type Page =
  | { page: "redirect"; to: string }
  | { page: "listing"; entry: FolderEntry; nav: Nav }
  | { page: "detail"; rel: string; item: DetailItem; nav: Nav };

// Plain Node, where the gen-* scripts and unit tests import this file, has no import.meta.env.
const vite: { env?: ImportMetaEnv } = { env: import.meta.env };
/** Ends in "/". */
const base = vite.env?.BASE_URL ?? "/";

const NO_SIBLINGS: SiblingNav = { prevLink: null, nextLink: null };

const SINGLE_FOLDER_LABEL = { site: "Mini Site", oplx: "OmniPlan File" };

function encodePath(relPath: string): string {
  return relPath.split("/").map(encodeURIComponent).join("/");
}

/** URL of a content file's raw bytes; every <img src> and download href uses it. */
export function assetUrl(relPath: string): string {
  return `${base}directory/${encodePath(relPath)}`;
}

/** URL of a theme option's file in public/, plus `query`. A full web address goes out as written. */
export function themeUrl(value: string, query = ""): string {
  return /^(https?:)?\/\//i.test(value) ? value : `${base}${value.replace(/^\//, "")}${query}`;
}

/**
 * URL of the page for a content path.
 *
 * A path holding "%", "#" or "?" gets a trailing slash, so the link points
 * straight at its folder's index.html. Without it the host has to redirect to
 * add the slash, and a host that builds that Location from the decoded path
 * (`/c#d.txt/`) cuts the URL at "#" or "?".
 */
export function pageUrl(relPath: string): string {
  if (relPath === "" || relPath === ".") return base;
  const slash = /[%#?]/.test(relPath) ? "/" : "";
  return `${base}${encodePath(relPath)}${slash}`;
}

/** Content path of a folder's child; the root folder's path is ".". */
export function childPath(folder: string, name: string): string {
  return folder === "." ? name : `${folder}/${name}`;
}

/** Each path's previous and next link within its list. */
function linkSiblings(paths: string[]): [string, SiblingNav][] {
  const link = (path: string | undefined) => (path === undefined ? null : pageUrl(path));
  return paths.map((path, i) => [path, { prevLink: link(paths[i - 1]), nextLink: link(paths[i + 1]) }]);
}

/** One crumb per path segment. A redirecting .slide folder links to where it opens, not to the redirect. */
function breadcrumb(path: string, slides: Map<string, string>): Crumb[] {
  if (path === ".") return [];
  const segments = path.split("/");
  return segments.map((segment, i) => {
    const folder = segments.slice(0, i + 1).join("/");
    return { name: displayName(segment), url: folder === path ? "" : pageUrl(slides.get(folder) ?? folder) };
  });
}

/** Every HTML page of the site, by content path. */
export function plan(entries: FolderEntry[]): { rel: string; page: Page }[] {
  const slides = new Map(entries.flatMap(({ path, slideTarget }) => (slideTarget === null ? [] : [[path, slideTarget]])));
  // .rss files have a page but no place in the previous/next order.
  const siblings = new Map(
    entries.flatMap(({ path, folders, files }) => [
      ...linkSiblings(folders.map((folder) => folder.path)),
      ...linkSiblings(files.filter((file) => file.enhancer === null).map((file) => childPath(path, file.name))),
    ]),
  );
  const nav = (rel: string): Nav => ({ ...(siblings.get(rel) ?? NO_SIBLINGS), breadcrumb: breadcrumb(rel, slides) });

  return entries.flatMap((entry): { rel: string; page: Page }[] => {
    const { path, enhancerFolder: kind } = entry;
    if (kind === "site" || kind === "oplx") {
      const item = { displayName: entry.displayName, ext: kind, kind, icon: kind, display: SINGLE_FOLDER_LABEL[kind] };
      // These pages never had previous/next links.
      return [{ rel: path, page: { page: "detail", rel: path, item, nav: { ...nav(path), ...NO_SIBLINGS } } }];
    }
    const folderPage: Page =
      entry.slideTarget === null
        ? { page: "listing", entry, nav: nav(path) }
        : { page: "redirect", to: pageUrl(entry.slideTarget) };
    const files = entry.files.filter((file) => fileHasPage(file.name));
    return [
      { rel: path, page: folderPage },
      ...files.map((item) => {
        const rel = childPath(path, item.name);
        return { rel, page: { page: "detail" as const, rel, item, nav: nav(rel) } };
      }),
    ];
  });
}
