import { defineCollection } from "astro:content";
import { fileURLToPath } from "node:url";
import { contentDir } from "./lib/cachePaths.ts";
import { subfolioLoader } from "./loaders/index.ts";

const filekindsPath = fileURLToPath(new URL("../config/filekinds.yml", import.meta.url));

export const collections = {
  folders: defineCollection({ loader: subfolioLoader({ contentDir: contentDir(), filekindsPath }) }),
};
