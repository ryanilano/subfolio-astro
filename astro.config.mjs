import { existsSync, readdirSync, renameSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sitemap from "@astrojs/sitemap";
import { defineConfig } from "astro/config";
import { contentDir } from "./src/lib/cachePaths.ts";
import { ContentTree } from "./src/lib/contentWalk.ts";
import { sweepUnpublishable } from "./src/lib/distSweep.ts";
import { fromParam, hasStandIn, withRealNames } from "./src/lib/routeParam.ts";

// Deploy knobs; unset means the public demo. The GitHub Pages workflow sets the base to
// "/subfolio-astro/", the archive deploy sets its own site and noindex.
const site = process.env.SUBFOLIO_SITE_URL ?? "https://subfolio-astro.ilano.fyi";
const base = process.env.SUBFOLIO_BASE_PATH ?? "/";
const noindex = process.env.SUBFOLIO_NOINDEX === "1";

// Astro turns URLs into NFC, while names written by macOS Finder are NFD: compare in NFC,
// or a "Café" folder with an -access file slips into the sitemap.
const asPrefix = (rel) => (rel ? `${rel.normalize("NFC")}/` : "");

/** Prefix of every folder with an -access file: "a/b/", or "" for the content root. */
function accessPrefixes(tree, rel = "") {
  if (!tree.enterDir(rel)) return [];
  const own = tree.readMeta(rel ? `${rel}/-access` : "-access") === null ? [] : [asPrefix(rel)];
  return [...own, ...tree.list(rel).filter((e) => e.isDir).flatMap((e) => accessPrefixes(tree, e.relPath))];
}

/**
 * The sitemap is a public list, so it follows the listing rules: no "-" or "." name
 * (-hidden, -thumbnails) anywhere in the path, and nothing at or under a folder with an
 * -access file. Those pages are still built, because -access isn't enforced.
 */
function sitemapFilter() {
  const locked = accessPrefixes(new ContentTree(contentDir()));
  const root = `/${base}/`.replace(/\/+/g, "/");
  return (page) => {
    const { pathname } = new URL(withRealNames(page));
    if (!pathname.startsWith(root)) return false; // can't tell which folder this is, so don't list it
    const names = pathname.slice(root.length).split("/").filter(Boolean).map(decodeURIComponent);
    const prefix = asPrefix(names.join("/"));
    return !names.some((name) => /^[-.]/.test(name)) && !locked.some((folder) => prefix.startsWith(folder));
  };
}

/** Give every built path with a routeParam stand-in its real "%", "#" or "?" back. */
function restoreNames(dist) {
  const paths = readdirSync(dist, { recursive: true }).filter((path) => hasStandIn(basename(path)));
  // Longest first, so a folder is renamed after what it holds.
  for (const path of paths.sort((a, b) => b.length - a.length)) {
    const to = join(dist, dirname(path), fromParam(basename(path)));
    if (existsSync(to)) throw new Error(`subfolio-dist-names: ${to} already exists`);
    renameSync(join(dist, path), to);
  }
}

const distNames = {
  name: "subfolio-dist-names",
  hooks: {
    "astro:build:done": ({ dir, logger }) => {
      const dist = fileURLToPath(dir);
      restoreNames(dist);
      // Astro copies public/ as it is, so a .DS_Store or -access file there is caught here.
      const removed = sweepUnpublishable(dist);
      if (removed.length) logger.info(`removed ${removed.length} unpublishable path(s): ${removed.join(", ")}`);
    },
  },
};

// A noindex build has no sitemap: it would list private URLs.
const sitemaps = noindex
  ? []
  : [sitemap({ filter: sitemapFilter(), serialize: (item) => ({ ...item, url: withRealNames(item.url) }) })];

export default defineConfig({
  site,
  base,
  integrations: [...sitemaps, distNames],
  vite: { css: { transformer: "lightningcss" } },
});
