import type { Loader } from "astro/loaders";
import { join } from "node:path";
import sharp from "sharp";
import { ContentTree, type TreeEntry } from "../lib/contentWalk.ts";
import {
  displayName,
  extOf,
  fileEnhancerOf,
  fileHasPage,
  folderEnhancerOf,
  isHidden,
  isThumbnailDir,
  positionOf,
} from "./conventions.ts";
import { collectEmbeds } from "./embeds.ts";
import { parseCut, parseFeature, parseInfo, parseLink, parsePageInfo, parsePop } from "./enhancers.ts";
import { kindByFile, loadFileKinds, type FileKind } from "./filekinds.ts";
import { accessRules, folderEntrySchema, type ChildFile, type ChildFolder, type FolderEntry } from "./schema.ts";
import { parseSubfolioYaml, readYaml } from "./yaml.ts";

interface SubfolioLoaderOptions {
  contentDir: string;
  filekindsPath: string;
}

/** Walks the content folder and stores one entry per folder, its file names and sidecars interpreted. */
export function subfolioLoader({ contentDir, filekindsPath }: SubfolioLoaderOptions) {
  return {
    name: "subfolio-loader",
    schema: folderEntrySchema,
    async load({ store, logger }) {
      store.clear();
      const kinds = loadFileKinds(filekindsPath);
      const tree = new ContentTree(contentDir);
      let count = 0;

      const walk = async (relDir: string): Promise<void> => {
        if (!tree.enterDir(relDir)) return;
        const children = tree.list(relDir);
        const data = await readFolder(relDir, children, { tree, kinds });
        store.set({ id: data.path, data });
        count++;
        for (const child of children) if (hasPage(child)) await walk(child.relPath);
      };
      await walk("");

      logger.info(`subfolio-loader: indexed ${count} folder(s) from ${tree.root}`);
    },
  } satisfies Loader;
}

type Role = "embed" | "feature" | "shortcut" | "sidecar" | "hidden" | "listed";

/** The order matters: embeds, features, shortcuts and sidecars are hidden names too. */
function roleOf({ name, isDir }: TreeEntry): Role {
  if (!isDir && positionOf(name)) return "embed";
  if (extOf(name) === "ftr") return "feature";
  if (extOf(name) === "cut") return "shortcut";
  if (!isDir && name.endsWith(".info")) return "sidecar";
  return isHidden(name) ? "hidden" : "listed";
}

/** Hidden folders have pages too, they are just not listed. */
function hasPage(child: TreeEntry): boolean {
  const role = roleOf(child);
  return child.isDir && (role === "listed" || role === "hidden") && !isThumbnailDir(child.name);
}

interface Context {
  tree: ContentTree;
  kinds: FileKind[];
}

async function readFolder(relDir: string, children: TreeEntry[], { tree, kinds }: Context): Promise<FolderEntry> {
  const withRole = (role: Role) => children.filter((c) => roleOf(c) === role);
  const listed = withRole("listed");
  const infos = new Map(withRole("sidecar").map((s) => [s.name.slice(0, -".info".length), parseInfo(readYaml(s.absPath))]));
  const features = withRole("feature").map((f) => parseFeature(readYaml(f.absPath)));
  const excluded = features.flatMap((f) => f.local ?? []);
  const name = relDir.slice(relDir.lastIndexOf("/") + 1) || ".";
  const access = tree.readMeta(relDir ? `${relDir}/-access` : "-access");
  // Through the tree, so a sidecar that links out of the content root is ignored.
  const ownInfo = relDir ? tree.resolveFile(`${relDir}.info`) : null;

  return folderEntrySchema.parse({
    path: relDir || ".",
    name,
    displayName: displayName(name),
    enhancerFolder: folderEnhancerOf(name),
    slideTarget: slideTarget(name, children),
    // Featured folders have their own entry, so they leave; featured files only get a page from here.
    folders: listed
      .filter((c) => c.isDir && !excluded.includes(c.name))
      .map((c) => ({ ...childFolder(c, tree), ...infos.get(c.name) })),
    files: listed.filter((c) => !c.isDir).map((c) => ({ ...childFile(c, kinds), ...infos.get(c.name) })),
    embeds: collectEmbeds(withRole("embed"), { contentRoot: tree.root, kinds }),
    features: await Promise.all(
      features.map(async (f) => ({ ...f, ...(f.image && (await imageSize(join(relDir, f.image), tree))) })),
    ),
    related: withRole("shortcut").map((c) => parseCut(readYaml(c.absPath), relDir)),
    access: access === null ? null : accessRules.parse(parseSubfolioYaml(access)),
    excluded,
    ...(ownInfo && parsePageInfo(readYaml(ownInfo))),
  });
}

/** Where a .slide folder opens, for its listing row, its redirect and its breadcrumb. */
function slideTarget(name: string, children: TreeEntry[]): string | null {
  if (folderEnhancerOf(name) !== "slide") return null;
  return children.find((c) => roleOf(c) === "listed" && !c.isDir && fileHasPage(c.name))?.relPath ?? null;
}

function childFolder({ name, relPath }: TreeEntry, tree: ContentTree): ChildFolder {
  return { name, displayName: displayName(name), path: relPath, slideTarget: slideTarget(name, tree.list(relPath)) };
}

function childFile({ name, absPath }: TreeEntry, kinds: FileKind[]): ChildFile {
  const enhancer = fileEnhancerOf(name);
  const { kind, icon, display } = kindByFile(name, kinds);
  const common = { name, displayName: displayName(name), ext: extOf(name), kind, icon, display };
  switch (enhancer) {
    case "link":
      return { ...common, enhancer, link: parseLink(readYaml(absPath), name.slice(0, name.lastIndexOf("."))) };
    case "pop":
      return { ...common, enhancer, popup: parsePop(readYaml(absPath)) };
    case "rss":
    case null:
      return { ...common, enhancer };
  }
}

/** An image that can't be read, or lies outside the content folder, has no size; the card then uses the one in the .ftr. */
async function imageSize(relPath: string, tree: ContentTree) {
  const absPath = tree.resolveFile(relPath);
  if (absPath === null) return {};
  try {
    const { width, height } = await sharp(absPath).metadata();
    return { imageWidth: width, imageHeight: height };
  } catch {
    return {};
  }
}
