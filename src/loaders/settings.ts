import { join } from "node:path";
import { readYaml, type Yaml } from "./yaml.ts";

/** Raw config maps with the PHP engine's keys. src/lib/site.ts maps them over the defaults. */

export const THEME_DEFAULT = "default";

export function loadSettings(configDir: string): Yaml {
  return readYaml(join(configDir, "settings.yml"));
}

export function loadThemeOptions(configDir: string, themeName: string): Yaml {
  return readYaml(join(configDir, "themes", themeName, "options.yml"));
}
