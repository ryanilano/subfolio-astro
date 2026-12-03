import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

/**
 * Root-level dot entries a static host needs: /.well-known/ (RFC 8615) and the
 * GitHub Pages .nojekyll marker (.github/workflows/pages.yml keeps it on purpose).
 */
const KEEP = new Set([".well-known", ".nojekyll"]);

/**
 * Remove every dot-prefixed file and folder from a built site, at any depth,
 * except the root `/.well-known/` and `/.nojekyll`. Returns the removed paths,
 * relative to `dir`, "/"-joined.
 *
 * The content walk never publishes dot entries (src/lib/contentWalk.ts), but Astro
 * copies `public/` into the build untouched, so a `.gitignore` or `.DS_Store`
 * placed under `public/` would otherwise ship (README "What never publishes").
 */
export function sweepDotEntries(dir: string): string[] {
  const removed: string[] = [];
  const walk = (abs: string, rel: string, depth: number) => {
    for (const e of readdirSync(abs, { withFileTypes: true })) {
      const relPath = rel ? `${rel}/${e.name}` : e.name;
      if (e.name.startsWith(".") && !(depth === 0 && KEEP.has(e.name))) {
        rmSync(join(abs, e.name), { recursive: true, force: true });
        removed.push(relPath);
        continue;
      }
      if (e.isDirectory()) walk(join(abs, e.name), relPath, depth + 1);
    }
  };
  walk(dir, "", 0);
  return removed;
}
