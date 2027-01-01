/**
 * Pre-build WebP/AVIF for position embeds (`-t-`/`-m-`/`-b-` images), the banners
 * in a folder listing. They are the heaviest files a page loads, so each gets a
 * width ladder and a full-size WebP in the embed cache (src/lib/imageLadder.ts):
 *   <relPath>.webp   <relPath>.<w>w.webp   <relPath>.<w>w.avif
 * The original stays the fallback and the download. Content is never written to.
 */
import sharp from "sharp";
import { positionOf } from "../src/loaders/conventions.ts";
import { ContentTree } from "../src/lib/contentWalk.ts";
import { contentDir } from "../src/lib/cachePaths.ts";
import { ImageRun, isFresh } from "../src/lib/imageLadder.ts";

const EFFORT = 6; // slowest WebP encode; the cache makes it a one-time cost
// 768 is what a phone picks (412 CSS px at 1.75 DPR); 1024 covers desktop.
const LADDER = { widths: [1024, 768, 480], webp: { quality: 82, effort: EFFORT }, avif: { quality: 55 } };

const run = new ImageRun("embed");

// No .gif: one WebP frame would drop its animation.
const embeds = new ContentTree(contentDir())
  .walkFiles()
  .filter((rel) => positionOf(rel.slice(rel.lastIndexOf("/") + 1)) && /\.(png|jpe?g)$/i.test(rel));

const made = await run.each(embeds, (rel) => `${rel}.`, async (source) => {
  const wrote = await run.ladder(source, LADDER);
  // The loader looks for exactly this file to decide whether a <picture> renders.
  const full = run.want(`${source.rel}.webp`);
  if (isFresh(full, source.stat)) return wrote ? "generated" : "fresh";
  await sharp(source.path).webp({ quality: 90, effort: EFFORT }).toFile(full);
  return "generated";
});

const swept = run.sweep();
console.log(`${run.label} ${embeds.length} embed(s) → ${made}, ${swept} orphan(s) removed (cache: ${run.root})`);
