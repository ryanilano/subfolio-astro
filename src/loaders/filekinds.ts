import { readFileSync } from "node:fs";
import { asString, isYamlMap, parseSubfolioYaml, type Yaml } from "./yaml.ts";
import { extOf } from "./conventions.ts";

/** One block of config/filekinds.yml (SPEC-filekinds). */
export interface FileKind {
  kind: string;
  icon: string;
  display: string;
  instructions: string | undefined;
  extensions: string[];
}

function kindOf(kind: string, block: Yaml): FileKind {
  const extensions: unknown[] = Array.isArray(block.extensions) ? block.extensions : [];
  return {
    kind,
    icon: asString(block.icon) ?? "gen",
    display: asString(block.display) ?? kind,
    instructions: asString(block.instructions),
    extensions: extensions.map((e) => String(e).toLowerCase()),
  };
}

let cached: FileKind[] | undefined;

/** The kinds in file order. Ours, not the author's, so a missing file is an error. */
export function loadFileKinds(configPath: string): FileKind[] {
  cached ??= Object.entries(parseSubfolioYaml(readFileSync(configPath, "utf8"))).flatMap(([kind, block]) =>
    isYamlMap(block) ? [kindOf(kind, block)] : [],
  );
  return cached;
}

const UNKNOWN: FileKind = { kind: "", icon: "gen", display: "", instructions: undefined, extensions: [] };

/** The first kind that lists the file's extension (SPEC-filekinds §4). */
export function kindByFile(name: string, kinds: FileKind[]): FileKind {
  return kinds.find((k) => k.extensions.includes(extOf(name))) ?? UNKNOWN;
}
