/**
 * Width ladders: an image re-encoded at a few widths, as `<name>.<w>w.{webp,avif}`
 * in an out-of-tree cache. ImageRun writes them before `astro build`
 * (scripts/gen-thumbs.mjs, scripts/gen-embeds.mjs); ladderSources reads them back.
 *
 * Written up front because the /directory route lists its files before any page
 * renders: a file made during render would have no route and 404 on a cold build.
 */
import { mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import type { Stats } from "node:fs";
import { readdir } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import sharp from "sharp";
import { cacheRoot, canSweep, claimCache, contentDir, sweepExpected } from "./cachePaths.ts";

type Format = "webp" | "avif";

export interface Ladder {
  /** Widest first. */
  widths: number[];
  webp: { quality: number; effort?: number };
  avif: { quality: number };
}

export interface Source {
  /** "/"-relative to the content root. */
  rel: string;
  path: string;
  stat: Stats;
}

export type Outcome = "generated" | "fresh" | "skipped";

/** Asked per output file: a fresh sibling must not hide a missing one. */
export function isFresh(out: string, source: Stats): boolean {
  const made = statSync(out, { throwIfNoEntry: false });
  return made !== undefined && made.mtime > source.mtime;
}

/** One run of a gen-* script over its cache: what it asks for stays, the rest is swept. */
export class ImageRun {
  readonly root: string;
  readonly label: string;
  private readonly kind: "thumb" | "embed";
  private readonly expected = new Set<string>();
  /** Path prefixes of sources that failed: they keep their earlier outputs. */
  private readonly failed: string[] = [];

  constructor(kind: "thumb" | "embed") {
    this.kind = kind;
    this.label = `[gen-${kind}s]`;
    this.root = cacheRoot(kind);
    if (!claimCache(kind)) {
      console.warn(`${this.label} cache folder has no subfolio marker and already holds files, so it was not swept (stale files can keep publishing). Empty it once to opt in.`);
    }
  }

  /** Ask for an output. Returns its absolute path, with its folder made. */
  want(rel: string): string {
    this.expected.add(rel);
    const out = join(this.root, rel);
    mkdirSync(dirname(out), { recursive: true, mode: 0o755 });
    return out;
  }

  /** Make every source's outputs, which all start with prefixOf(rel). One bad image never breaks the build. */
  async each(rels: string[], prefixOf: (rel: string) => string, make: (source: Source) => Promise<Outcome>): Promise<string> {
    const count = { generated: 0, fresh: 0, skipped: 0 };
    for (const rel of rels) {
      try {
        const path = join(contentDir(), rel);
        count[await make({ rel, path, stat: statSync(path) })]++;
      } catch (err) {
        console.warn(`${this.label} skipped ${rel}: ${err instanceof Error ? err.message : String(err)}`);
        this.failed.push(prefixOf(rel));
        count.skipped++;
      }
    }
    return `${count.generated} generated, ${count.fresh} fresh, ${count.skipped} skipped`;
  }

  /** Write a source's ladder in both formats, never wider than the source. True when a file was written. */
  async ladder(source: Source, ladder: Ladder): Promise<boolean> {
    const { width } = await sharp(source.path).metadata();
    const fitting = ladder.widths.filter((w) => w <= width);
    const widths = fitting.length > 0 ? fitting : [width];
    const wrote = await Promise.all([
      this.rungs(source, { ...ladder, widths }, "webp"),
      this.rungs(source, { ...ladder, widths }, "avif"),
    ]);
    return wrote.includes(true);
  }

  /**
   * Widest first, dropping every rung no smaller in bytes than a wider one: it
   * would cost a narrow screen more for less. Runs on a warm cache too, where it
   * encodes only what is missing.
   */
  private async rungs({ rel, path, stat }: Source, ladder: Ladder, format: Format): Promise<boolean> {
    const rungs = await Promise.all(
      ladder.widths.map(async (width) => {
        const name = `${rel}.${width}w.${format}`;
        const out = this.want(name);
        if (isFresh(out, stat)) return { name, out, bytes: null, size: statSync(out).size };
        const bytes = await sharp(path).resize({ width, withoutEnlargement: true }).toFormat(format, ladder[format]).toBuffer();
        return { name, out, bytes, size: bytes.length };
      }),
    );
    let smallest = Infinity;
    let wrote = false;
    for (const { name, out, bytes, size } of rungs) {
      if (size >= smallest) {
        console.log(`${this.label} pruned ${name} (${size} B ≥ a wider rung's ${smallest} B)`);
        rmSync(out, { force: true });
        continue;
      }
      smallest = size;
      if (bytes) {
        writeFileSync(out, bytes);
        wrote = true;
      }
    }
    return wrote;
  }

  /** Drop every cached file this run did not ask for. Returns how many. */
  sweep(): number {
    return canSweep(this.kind) ? sweepExpected(this.root, this.expected, this.failed) : 0;
  }
}

/** One `srcset` value per format, "" when the cache holds no such file. */
export type Sources = Record<Format, string>;

// Listed once per folder: a folder of n images would otherwise be read n times.
const listings = new Map<string, Promise<string[]>>();

function filesIn(dir: string): Promise<string[]> {
  const known = listings.get(dir);
  if (known) return known;
  const names = readdir(dir).catch(() => []); // no ladder was made for this folder
  listings.set(dir, names);
  return names;
}

/**
 * The ladder on disk for the cache path `abs`, published under `url`. Widths come
 * from the file names, because rungs get dropped.
 */
export async function ladderSources(abs: string, url: string): Promise<Sources> {
  const prefix = `${basename(abs)}.`;
  const rungs = (await filesIn(dirname(abs)))
    .filter((name) => name.startsWith(prefix))
    .map((name) => name.slice(prefix.length));
  const srcset = (format: Format) => {
    const isRung = new RegExp(`^\\d+w\\.${format}$`);
    return joinCandidates(rungs.filter((r) => isRung.test(r)).map((r) => ({ w: parseInt(r, 10), url: `${url}.${r}` })));
  };
  return { avif: srcset("avif"), webp: srcset("webp") };
}

/**
 * A lone candidate goes out as a bare URL. With a `w` descriptor the browser takes
 * the image's own width from `sizes`, and where CSS lets that width through
 * (`img { width: auto }` in _gallery.scss) it upscales the image.
 */
function joinCandidates(rungs: { w: number; url: string }[]): string {
  const [first, ...rest] = rungs.sort((a, b) => a.w - b.w);
  return first && rest.length === 0 ? first.url : rungs.map((r) => `${r.url} ${r.w}w`).join(", ");
}

/** `sizes` for a srcset, only where there is a choice to make (see joinCandidates). */
export function sizesFor(srcset: string, sizes: string): string | undefined {
  return srcset.includes(",") ? sizes : undefined;
}
