import { z } from "astro/zod";

/**
 * What the loader emits: one entry per folder, the thing that renders as a page.
 * The types every page and component uses are inferred from here.
 */

const embed = z.discriminatedUnion("type", [
  z.object({ type: z.literal("txt"), rawText: z.string() }),
  /** `src` is relative to the content root; `hasWebp`: gen-embeds.mjs wrote `<src>.webp`. */
  z.object({ type: z.literal("img"), src: z.string(), hasWebp: z.boolean() }),
  z.object({ type: z.literal("rss"), feedurl: z.string(), count: z.number() }),
]);

const common = z.object({
  name: z.string(),
  displayName: z.string(),
  ext: z.string(),
  /** Key in filekinds.yml. Not the enhancer: `.com` has kind "link" and a page, `.link` has none. */
  kind: z.string(),
  icon: z.string(),
  display: z.string(),
  /** `comment:` and `alt:` of the sibling `<name>.info` sidecar. */
  comment: z.string().optional(),
  alt: z.string().optional(),
});

const link = z.object({ url: z.string(), target: z.string(), comment: z.string().optional() });

const popup = z.object({
  url: z.string(),
  name: z.string(),
  style: z.string(),
  width: z.number(),
  height: z.number(),
  comment: z.string().optional(),
});

const childFile = z.discriminatedUnion("enhancer", [
  common.extend({ enhancer: z.null() }),
  common.extend({ enhancer: z.literal("rss") }),
  common.extend({ enhancer: z.literal("link"), link }),
  common.extend({ enhancer: z.literal("pop"), popup }),
]);

const childFolder = z.object({
  name: z.string(),
  displayName: z.string(),
  path: z.string(),
  /** `.slide` folders only: path of the first visible child, which the row links to. */
  slideTarget: z.string().nullable(),
  comment: z.string().optional(),
});

const feature = z.object({
  link: z.string(),
  title: z.string().optional(),
  description: z.string().optional(),
  target: z.string().optional(),
  /** Relative to the folder, usually under -thumbnails-custom/. */
  image: z.string().optional(),
  /** Card size from the .ftr, then the image's own pixels. */
  width: z.number().optional(),
  height: z.number().optional(),
  imageWidth: z.number().optional(),
  imageHeight: z.number().optional(),
});

const related = z.object({ name: z.string(), url: z.string() });

const names = z.array(z.coerce.string()).optional().catch(undefined);

/** `-access` rules are parsed, never enforced: everything served is public. */
export const accessRules = z.object({
  allow_users: names,
  allow_groups: names,
  deny_users: names,
  deny_groups: names,
  /** Rules that don't reach sub-folders (SPEC-access). */
  current_folder: z.record(z.string(), z.unknown()).optional().catch(undefined),
});

export const folderEntrySchema = z.object({
  /** Relative to the content root, "." for the root itself. Also the collection id. */
  path: z.string(),
  name: z.string(),
  displayName: z.string(),
  /** `.site` and `.oplx` folders render as one detail page, `.slide` redirects to its first file. */
  enhancerFolder: z.enum(["slide", "site", "oplx"]).nullable(),
  folders: z.array(childFolder),
  files: z.array(childFile),
  embeds: z.object({ top: z.array(embed), middle: z.array(embed), bottom: z.array(embed) }),
  features: z.array(feature),
  related: z.array(related),
  access: accessRules.nullable(),
  /** Names a .ftr features, left out of the plain listing. Their files stay in `files`: they need a page. */
  excluded: z.array(z.string()),
  /** `title:`, `description:` and `image:` of this folder's own `<name>.info` sidecar. */
  pageTitle: z.string().optional(),
  pageDescription: z.string().optional(),
  pageImage: z.string().optional(),
});

export type FolderEntry = z.infer<typeof folderEntrySchema>;
export type ChildFile = z.infer<typeof childFile>;
/** A file with its own page. */
export type DetailFile = Extract<ChildFile, { enhancer: null | "rss" }>;
export type ChildFolder = z.infer<typeof childFolder>;
export type Embed = z.infer<typeof embed>;
export type Feature = z.infer<typeof feature>;
export type Related = z.infer<typeof related>;
