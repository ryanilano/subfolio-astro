/** `srcset` values for a position embed, from the ladder scripts/gen-embeds.mjs wrote. */
import { join } from "node:path";
import { cacheRoot } from "./cachePaths.ts";
import { ladderSources, type Sources } from "./imageLadder.ts";
import { assetUrl } from "./routing.ts";

const embedCache = cacheRoot("embed");

export function embedVariantsFor(relPath: string): Promise<Sources> {
  return ladderSources(join(embedCache, relPath), assetUrl(relPath));
}
