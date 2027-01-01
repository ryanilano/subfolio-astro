/**
 * Zip every .oplx folder, before `astro build` (see package.json), into
 * .oplx-cache/<key>/<folder path>.zip. The /directory route serves the zips from
 * there; nothing is ever written to the content folder.
 *
 * Location stripping: every file goes into the zip through publishedBytes(), the
 * same filter the /directory route applies (settings.yml strip_location /
 * strip_all_metadata). A file the stripper can't make safe stops the build, like
 * it does in the route, and so does a zip that can't be written.
 */
import { ZipArchive } from "archiver";
import { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { publishedBytes, STRIP_VERSION } from "../src/lib/stripMetadata.ts";
import { imageStripMode } from "../src/lib/site.ts";
import { ContentTree } from "../src/lib/contentWalk.ts";
import { cacheRoot, canSweep, claimCache, contentDir, sweepExpected } from "../src/lib/cachePaths.ts";
import { isThumbnailDir } from "../src/loaders/conventions.ts";

const contentRoot = contentDir();
const zipRoot = cacheRoot("oplx");
// Every walk goes through the publication policy, so a zip never carries dot
// files, -access, or the target of a symlink that leaves the content root.
const tree = new ContentTree(contentRoot);

/**
 * What a cached zip must have been built with to be reused. `walk-v1`: zips made
 * before the shared publication policy may carry dot files or symlink targets.
 */
const stripTag = `strip-v${STRIP_VERSION}:${imageStripMode ?? "none"}:walk-v1`;

/** Where a zip's buildRecord() is kept: a dot file beside it, never served. */
const recordOf = (zip) => join(dirname(zip), `.${basename(zip)}.strip`);

/** Every .oplx folder below relDir, not looking inside one. */
function oplxFolders(relDir = "") {
  return tree
    .list(relDir)
    .filter((e) => e.isDir && !isThumbnailDir(e.name))
    .flatMap((e) => (e.name.endsWith(".oplx") ? [e.relPath] : oplxFolders(e.relPath)));
}

/** Everything in a folder, each subfolder before what it holds. */
function contentsOf(relDir) {
  return tree.list(relDir).flatMap((e) => {
    const entry = { ...e, stat: statSync(e.absPath) };
    return e.isDir ? [entry, ...contentsOf(e.relPath)] : [entry];
  });
}

/** What a zip is built from: the strip mode, and each file's path, time and size. */
function buildRecord(entries) {
  // A folder's own time is left out: it also changes for files that are never published.
  const files = entries.map(({ relPath, isDir, stat }) => (isDir ? [relPath] : [relPath, stat.mtimeMs, stat.size]));
  return JSON.stringify([stripTag, files]);
}

/** Built from these same files, with the current strip mode. */
function isFresh(zip, record) {
  try {
    return existsSync(zip) && readFileSync(recordOf(zip), "utf8") === record;
  } catch {
    return false; // no record yet
  }
}

/** Returns "created", "fresh" or "skipped". */
async function zipFolder(folder) {
  const zip = join(zipRoot, `${folder}.zip`);
  try {
    const entries = contentsOf(folder);
    const record = buildRecord(entries);
    if (isFresh(zip, record)) return "fresh";

    const archive = new ZipArchive({ zlib: { level: 9 } });
    for (const { relPath, absPath, isDir, stat } of entries) {
      // Names start inside the folder, and a folder's ends in "/".
      const name = relPath.slice(folder.length + 1) + (isDir ? "/" : "");
      const bytes = isDir ? null : publishedBytes(relPath, readFileSync(absPath), imageStripMode);
      archive.append(bytes, { name, date: stat.mtime, mode: stat.mode });
    }
    mkdirSync(dirname(zip), { recursive: true });
    rmSync(recordOf(zip), { force: true }); // written again only once the zip is whole
    await Promise.all([pipeline(archive, createWriteStream(zip)), archive.finalize()]);
    writeFileSync(recordOf(zip), record);
    return "created";
  } catch (err) {
    // Not lenient: this folder could leak a location, and so could its old zip.
    // If the removal fails too, that error ends the run.
    rmSync(zip, { force: true });
    rmSync(recordOf(zip), { force: true });
    console.error(`[gen-oplx] ${err.message}`);
    process.exitCode = 1;
    return "skipped";
  }
}

if (!claimCache("oplx", contentRoot)) {
  console.warn(`[gen-oplx] cache folder has no subfolio marker and already holds files, so it was not swept (stale files can keep publishing). Empty it once to opt in.`);
}
const folders = oplxFolders();
const tally = { created: 0, fresh: 0, skipped: 0 };
for (const folder of folders) tally[await zipFolder(folder)]++;
// A deleted folder's zip must stop shipping (src/lib/cachePaths.ts, F5).
const expected = new Set(folders.flatMap((folder) => [`${folder}.zip`, recordOf(`${folder}.zip`)]));
const swept = canSweep("oplx", contentRoot) ? sweepExpected(zipRoot, expected) : 0;
console.log(
  `[gen-oplx] ${folders.length} folder(s) → ${tally.created} created, ${tally.fresh} fresh, ${tally.skipped} skipped, ${swept} orphan(s) removed (cache: ${zipRoot})`,
);
