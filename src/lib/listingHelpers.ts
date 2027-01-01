/** What a folder page lists: the rows of upstream SubfolioFiles::files_and_folders(). */
import { join } from "node:path";
import type { ChildFile, ChildFolder, FolderEntry } from "../loaders/schema.ts";
import { contentDir } from "./cachePaths.ts";
import { ContentTree } from "./contentWalk.ts";
import { bytesOf, facts, formatSize } from "./fileFacts.ts";
import { childPath, pageUrl } from "./routing.ts";
import { defaultOptions } from "./site.ts";

export interface Row {
  name: string;
  url: string;
  target: string;
  icon: string;
  size: string;
  date: string;
  kind: string;
  comment: string;
}

/** A file featured by a .ftr stays in entry.files (it has a page) but shows only as its card. */
export function listedFiles(entry: FolderEntry): { file: ChildFile; path: string }[] {
  return entry.files
    .filter((file) => !entry.excluded.includes(file.name))
    .map((file) => ({ file, path: childPath(entry.path, file.name) }));
}

function label(displayName: string): string {
  const name = defaultOptions.replace_dash_space ? displayName.replaceAll("-", " ") : displayName;
  return defaultOptions.replace_underscore_space ? name.replaceAll("_", " ") : name;
}

/** Where a file's row goes, and what the file itself says about that. */
function action(file: ChildFile, path: string): { url: string; target: string; comment?: string | undefined } {
  switch (file.enhancer) {
    case "link":
      return file.link;
    case "pop": {
      const { url, name, width, height, style, comment } = file.popup;
      return {
        url: `javascript:A17.Helpers.pop('${url}','${name}',${width},${height},'${style}');`,
        target: "_self",
        comment,
      };
    }
    case "rss":
    case null:
      return { url: pageUrl(path), target: "_blank" };
  }
}

function fileRow(file: ChildFile, path: string): Row {
  const { url, target, comment = file.comment ?? "" } = action(file, path);
  const { size, date } = facts(join(contentDir(), path));
  return { name: label(file.displayName), url, target, icon: file.icon || "gen", size, date, kind: file.display, comment };
}

function folderRow(folder: ChildFolder, tree: ContentTree): Row {
  // Only what the folder publishes counts, so .git and -access never do.
  const bytes = tree
    .walkFiles(folder.path)
    .reduce((total, path) => total + bytesOf(join(contentDir(), path)), 0);
  return {
    name: label(folder.displayName),
    // A slide show opens at its first child; slideTarget is already a root-relative path.
    url: pageUrl(folder.slideTarget ?? folder.path),
    target: "",
    icon: "dir",
    size: formatSize(bytes),
    // A folder's own date says when it was copied in, not when the work happened.
    date: "—",
    kind: "",
    comment: folder.comment ?? "",
  };
}

/** Files and folders in one list by shown name, so a prefix like 000- can pin either first. */
export function listingRows(entry: FolderEntry): Row[] {
  const tree = new ContentTree(contentDir());
  return [
    ...entry.folders.map((folder) => folderRow(folder, tree)),
    ...listedFiles(entry).map(({ file, path }) => fileRow(file, path)),
  ].sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
}
