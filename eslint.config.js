// Run: npm run lint   (needs .astro/types.d.ts, which the build or `npx astro sync` writes)
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";
import astro from "eslint-plugin-astro";

const size = {
  complexity: ["error", 8],
  "max-depth": ["error", 3],
  "max-params": ["error", 3],
  "max-lines-per-function": ["error", { max: 40, skipBlankLines: true, skipComments: true }],
  "max-lines": ["error", { max: 400, skipBlankLines: true, skipComments: true }],
  "no-nested-ternary": "error",
  "no-empty": "error", // a catch block needs code or a comment saying why it is safe to ignore
};

const typed = { project: "./tsconfig.eslint.json", tsconfigRootDir: import.meta.dirname, extraFileExtensions: [".astro"] };

export default defineConfig(
  globalIgnores(["dist/", "public/", "content/", ".astro/", "tests/fixtures/"]),
  // No inline "eslint-disable": an exception is a reviewed line in this file.
  { linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: "error" } },
  astro.configs.recommended,
  {
    files: ["src/**/*.ts", "src/**/*.astro"],
    extends: [tseslint.configs.strictTypeChecked],
    languageOptions: { parserOptions: typed },
    rules: {
      ...size,
      // Not in strictTypeChecked, so named here.
      "@typescript-eslint/no-unsafe-type-assertion": "error",
      "@typescript-eslint/switch-exhaustiveness-check": ["error", {
        allowDefaultCaseForExhaustiveSwitch: false,
        considerDefaultExhaustiveForUnions: false,
        requireDefaultForNonUnion: true,
      }],
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
    },
  },
  {
    files: ["src/**/*.astro"],
    languageOptions: {
      parser: astro.configs.base.find((c) => c.name === "astro/base").languageOptions.parser,
      parserOptions: { parser: tseslint.parser, ...typed },
    },
    // Astro types a template element as any, so returning markup trips this rule (plugin user guide).
    rules: { "@typescript-eslint/no-unsafe-return": "off" },
  },
  { files: ["scripts/**/*.mjs"], rules: size },
  // Exceptions. The walk, cache and publish guards stay as they are: they closed a real leak, and
  // a comparison of two builds can't show a new one.
  { files: ["src/lib/contentWalk.ts", "src/pages/directory/*.ts"], rules: { complexity: ["error", 11] } },
  {
    files: ["src/lib/cachePaths.ts"],
    rules: {
      complexity: ["error", 12],
      "max-depth": ["error", 4],
      "@typescript-eslint/no-unsafe-type-assertion": "off", // the keys of our own constant table
    },
  },
);
