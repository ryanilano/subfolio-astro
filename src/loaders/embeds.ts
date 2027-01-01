import { existsSync } from "node:fs";
import { join } from "node:path";
import { cacheRoot } from "../lib/cachePaths.ts";
import { positionOf, type Position } from "./conventions.ts";
import { kindByFile, type FileKind } from "./filekinds.ts";
import { asNumber, asString, readTextOrEmpty, readYaml } from "./yaml.ts";
import type { Embed, FolderEntry } from "./schema.ts";

const webpCache = cacheRoot("embed");

interface EmbedFile {
  name: string;
  relPath: string;
}
interface EmbedContext {
  contentRoot: string;
  kinds: FileKind[];
}

/** A folder's "-t-", "-m-" and "-b-" files by position. What is no image or feed is text. */
export function collectEmbeds(files: EmbedFile[], ctx: EmbedContext): FolderEntry["embeds"] {
  const at = (p: Position) => files.filter((f) => positionOf(f.name) === p).map((f) => embedOf(f, ctx));
  return { top: at("top"), middle: at("middle"), bottom: at("bottom") };
}

function embedOf({ name, relPath }: EmbedFile, { contentRoot, kinds }: EmbedContext): Embed {
  const abs = join(contentRoot, relPath);
  switch (kindByFile(name, kinds).kind) {
    case "img":
      return { type: "img", src: relPath, hasWebp: existsSync(join(webpCache, `${relPath}.webp`)) };
    case "rss": {
      const doc = readYaml(abs);
      return { type: "rss", feedurl: asString(doc.feedurl) ?? "", count: asNumber(doc.count, 10) };
    }
    default:
      return { type: "txt", rawText: readTextOrEmpty(abs) };
  }
}
