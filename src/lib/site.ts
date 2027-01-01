/**
 * Site configuration: every config key the port reads, each with its source file,
 * type and default on one line. `settings` is config/settings.yml, `options` is the
 * active theme's options.yml; a missing file, key or malformed value gives the default.
 *
 * Accepted in those files but read by nothing: site_root, text_rendering
 * (SUBFOLIO_TEXT_RENDERING decides), thumbnail_max_filesize, default_sort,
 * default_sort_order, display_send_page, display_tiny_url, hide_locked_folders.
 */
import { asNumber, asString } from "../loaders/yaml.ts";
import { loadSettings, loadThemeOptions, THEME_DEFAULT } from "../loaders/settings.ts";
import type { StripMode } from "./stripMetadata.ts";

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
  copy: "©",
  reg: "®",
  trade: "™",
  mdash: "—",
  ndash: "–",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
};

/** Legacy settings write `&copy;` in plain-text values: PHP printed them raw, Astro escapes them. */
function decodeHtmlEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|[a-z][a-z0-9]*);/gi, (match, body: string) => {
    if (!body.startsWith("#")) return NAMED_ENTITIES[body.toLowerCase()] ?? match;
    const code = Number(body.slice(1).replace(/^x/i, "0x"));
    return Number.isNaN(code) ? match : String.fromCodePoint(code);
  });
}

const BOOLEANS = new Map([["true", true], ["false", false]]);

/** true/false, or those words in any case; undefined for anything else. */
const readBool = (value: unknown) => BOOLEANS.get(asString(value)?.toLowerCase() ?? "");

const text = (value: unknown, fallback: string) => asString(value) ?? fallback;
const bool = (value: unknown, fallback: boolean) => readBool(value) ?? fallback;

/**
 * Boolean for the privacy settings: a value that isn't true or false (yes, on, 1, a
 * typo) stops the build, because falling back could publish what the owner meant to remove.
 */
export function parseStrictBool(key: string, value: unknown, fallback: boolean): boolean {
  const parsed = readBool(value ?? fallback);
  if (parsed !== undefined) return parsed;
  throw new Error(
    `settings.yml: ${key}: ${JSON.stringify(value)} is not a boolean. ` +
      `Use true or false (default ${fallback}).`,
  );
}

const LISTING_MODES = ["list", "grid", "masonry"] as const;

const configDir = process.env.SUBFOLIO_CONFIG_DIR ?? "./config";
const settings = loadSettings(configDir);

/**
 * Active theme. SUBFOLIO_THEME lets one deploy pick a theme without editing the
 * committed settings.yml, so the demo and its tests keep the default one.
 */
export const activeTheme = process.env.SUBFOLIO_THEME ?? (asString(settings.theme) || THEME_DEFAULT);
const options = loadThemeOptions(configDir, activeTheme);

export const siteConfig = {
  site_title: text(settings.site_name, "Subfolio"),
  /** Shown as the first breadcrumb. */
  site_domain: text(settings.site_domain, "subfolio.local"),
  site_meta_description: text(settings.site_meta_description, ""),
  site_copyright: decodeHtmlEntities(text(settings.site_copyright, "© Subfolio")),
  /** Trusted HTML: it is the site author's own config file. */
  site_footer_credit: text(settings.site_footer_credit, ""),
  /** Google Analytics 4 ID ("G-..."). Empty = no analytics. */
  google_analytics_code: text(settings.google_analytics_code, ""),

  /** Empty = the site title as text. */
  site_logo_url: text(options.site_logo_url, "/images/logos/area17_logo.svg"),
  site_logo_width: asNumber(options.site_logo_width, 100),
  site_logo_height: asNumber(options.site_logo_height, 53),
  site_favicon_url: text(options.site_favicon_url, "/images/favicon.ico"),
  /** src/config/colors-<name>.yml */
  color_palette: text(options.color_palette, "default"),

  /** Not read from a file. In MB: a larger image shows the download box. */
  display_max_filesize: 5,
  /** Not read from a file. */
  shadow_style_css: "0 2px 12px rgba(0,0,0,0.15)",
};

/** How the theme shows a listing and the page around it. */
export const defaultOptions = {
  thumbnail_height: asNumber(options.thumbnail_height, 240),
  replace_underscore_space: bool(options.replace_underscore_space, true),
  replace_dash_space: bool(options.replace_dash_space, true),
  display_file_extensions: bool(options.display_file_extensions, true),
  display_file_names_in_gallery: bool(options.display_file_names_in_gallery, true),

  listing_mode: LISTING_MODES.find((mode) => mode === asString(options.listing_mode)) ?? "list",
  icon_set_list: text(options.icon_set_list, "list"),
  icon_set_grid: text(options.icon_set_grid, "grid"),
  display_icons: bool(options.display_icons, true),
  display_name: bool(options.display_name, true),
  display_size: bool(options.display_size, true),
  display_date: bool(options.display_date, true),
  display_kind: bool(options.display_kind, true),
  display_comment: bool(options.display_comment, false),

  display_header: bool(options.display_header, true),
  display_collapse_header: bool(options.display_collapse_header, true),
  display_breadcrumb: bool(options.display_breadcrumb, true),
  display_navigation: bool(options.display_navigation, true),
  display_file_listing_header: bool(options.display_file_listing_header, true),
  display_updated_since: bool(options.display_updated_since, true),
  display_copyright: bool(options.display_copyright, true),
  display_info: bool(options.display_info, true),
};

export type Options = typeof defaultOptions;

const location: StripMode | null = parseStrictBool("strip_location", settings.strip_location, true)
  ? "location"
  : null;

/**
 * What comes off every published image, in the /directory route and in .oplx zips:
 * its place, all metadata, or (null) nothing. See src/lib/stripMetadata.ts.
 */
export const imageStripMode: StripMode | null =
  parseStrictBool("strip_all_metadata", settings.strip_all_metadata, false) ? "all" : location;
