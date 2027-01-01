import { readFileSync } from "node:fs";
import { parse } from "yaml";

/** Lenient readers for files people write by hand: a bad one reads as empty, never stops the build. */

export type Yaml = Record<string, unknown>;

export function isYamlMap(v: unknown): v is Yaml {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function readTextOrEmpty(absPath: string): string {
  try {
    return readFileSync(absPath, "utf8");
  } catch {
    return "";
  }
}

/** Files written for PHP's Spyc parser use `key:>` for a folded text; standard YAML needs `key: >`. */
export function parseSubfolioYaml(src: string): Yaml {
  try {
    const doc: unknown = parse(src.replace(/^(\s*[^\s:#][^:\n]*):>[ \t]*$/gm, "$1: >"));
    return isYamlMap(doc) ? doc : {};
  } catch {
    return {};
  }
}

export function readYaml(absPath: string): Yaml {
  return parseSubfolioYaml(readTextOrEmpty(absPath));
}

/** A YAML value as a number, or the fallback. */
export function asNumber(v: unknown, fallback: number): number {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : fallback;
}

/** A YAML value as trimmed text, or undefined. */
export function asString(v: unknown): string | undefined {
  if (typeof v === "string") return v.trim();
  return typeof v === "number" || typeof v === "boolean" ? String(v) : undefined;
}
