/**
 * Pre-build gallery thumbnails, into the thumb cache (src/lib/imageLadder.ts says
 * why up front). Ports FileFolder::get_thumbnail_url()'s rules, SPEC-thumbnails §3:
 *   <parent>/-thumbnails/<name>                            auto thumbnail, + .webp and .avif
 *   <parent>/-thumbnails-custom/<name>.<w>w.{webp,avif}    ladder for the author's own thumbnail
 * An author's thumbnail stays the fallback and the download. Content is never written to.
 */
import { join } from "node:path";
import sharp from "sharp";
import { loadSettings } from "../src/loaders/settings.ts";
import { asNumber } from "../src/loaders/yaml.ts";
import { autoThumbPath } from "../src/lib/thumbName.ts";
import { ContentTree } from "../src/lib/contentWalk.ts";
import { contentDir } from "../src/lib/cachePaths.ts";
import { ImageRun, isFresh } from "../src/lib/imageLadder.ts";

const THUMB_HEIGHT = 240;
// Twice the display size, for retina. Masonry fixes the width; list and grid the height.
const SIZE = process.env.SUBFOLIO_LISTING_MODE === "masonry" ? { width: 640 } : { height: 2 * THUMB_HEIGHT };
const WEBP = { quality: 80 };
const AVIF = { quality: 55 };
const LADDER = { widths: [1024, 640, 320], webp: WEBP, avif: AVIF };

// settings.yml `thumbnail_max_filesize`: a heavier image gets no thumbnail (SPEC-config §2, row 15).
const MAX_MB = asNumber(loadSettings(process.env.SUBFOLIO_CONFIG_DIR ?? "./config").thumbnail_max_filesize, 1);
const tooHeavy = (stat) => stat.size > MAX_MB * 1024 * 1024;

const run = new ImageRun("thumb");

// "-thumbnails" is made, never a source.
const files = new ContentTree(contentDir())
  .walkFiles("", (dir) => dir.name === "-thumbnails")
  .filter((rel) => /\.(gif|png|jpe?g|webp|svg)$/i.test(rel));
// Path inside an author's thumbnail folder ("_custom" is the older spelling). Only its direct files count.
const inCustomDir = (rel) => /(?:^|\/)-thumbnails[-_]custom\/(.*)/.exec(rel)?.[1];
const images = files.filter((rel) => inCustomDir(rel) === undefined);
const customThumbs = files.filter((rel) => inCustomDir(rel)?.includes("/") === false);

const auto = await run.each(images, autoThumbPath, async ({ rel, path, stat }) => {
  const thumb = autoThumbPath(rel);
  const fresh = isFresh(join(run.root, thumb), stat);
  if (!fresh && (tooHeavy(stat) || (await sharp(path).metadata()).height <= THUMB_HEIGHT)) return "skipped";
  const [base, webp, avif] = ["", ".webp", ".avif"].map((ext) => run.want(thumb + ext));
  if (fresh) return "fresh";
  const resized = () => sharp(path).resize({ ...SIZE, withoutEnlargement: true });
  // The base's format follows its file name.
  await Promise.all([resized().toFile(base), resized().webp(WEBP).toFile(webp), resized().avif(AVIF).toFile(avif)]);
  return "generated";
});

const custom = await run.each(customThumbs, (rel) => `${rel}.`, async (source) => {
  if (tooHeavy(source.stat)) return "skipped";
  return (await run.ladder(source, LADDER)) ? "generated" : "fresh";
});

const swept = run.sweep();
console.log(`${run.label} ${images.length} image(s) → ${auto}, ${swept} orphan(s) removed (cap: ${MAX_MB} MB, cache: ${run.root})`);
console.log(`${run.label} ${customThumbs.length} custom thumb(s) → ${custom} (variants only; originals untouched)`);
