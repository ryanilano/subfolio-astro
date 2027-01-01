import { readFileSync } from "node:fs";
import { parseSubfolioYaml } from "../loaders/yaml.ts";

/** A missing or malformed palette file gives the built-in colors. */
function readPalette(name: string): Record<string, unknown> {
  try {
    return parseSubfolioYaml(readFileSync(`src/config/colors-${name}.yml`, "utf8"));
  } catch {
    return {};
  }
}

/**
 * The colors of src/config/colors-<name>.yml. An optional color that isn't set takes
 * a main one, as in upstream's template_colors.php.
 */
export function loadColorPalette(name: string) {
  const palette = readPalette(name);
  const color = (key: string, fallback: string) => {
    const value = palette[key];
    return (typeof value === "string" && value.trim()) || fallback;
  };
  const main = {
    back: color("back", "white"),
    main_link: color("main_link", "#1a1a1a"),
    main_link_hover: color("main_link_hover", "#808080"),
    main_link_back_hover: color("main_link_back_hover", "#f5f5f5"),
    flash: color("flash", "red"),
    text_strong: color("text_strong", "#191919"),
    text: color("text", "#7F7F7F"),
    text_light: color("text_light", "#808080"),
    text_dimmed: color("text_dimmed", "#CCC"),
    line: color("line", "#E4E4E4"),
  };
  return {
    ...main,
    border: color("border", main.line),
    gallery_link: color("gallery_link", main.main_link),
    gallery_link_hover: color("gallery_link_hover", main.main_link_hover),
    gallery_back: color("gallery_back", color("main_link_back_color", "#ffffff")),
    gallery_back_hover: color("gallery_back_hover", main.main_link_back_hover),
    feature_link: color("feature_link", main.main_link),
    feature_link_hover: color("feature_link_hover", main.back),
    feature_text_hover: color("feature_text_hover", main.text),
    feature_back: color("feature_back", main.main_link_back_hover),
    feature_back_hover: color("feature_back_hover", main.main_link_hover),
    sub_link: color("sub_link", main.text),
    sub_link_hover: color("sub_link_hover", main.main_link_hover),
    back_shift: color("back_shift", main.main_link_back_hover),
  };
}
