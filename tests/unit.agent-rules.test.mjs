/**
 * Source lints for the Astro traps and component contract (no build needed).
 *
 * These rules used to live as prose in AGENTS.md and src/components/README.md.
 * Each failure message says how to fix it.
 *
 * Run:  node --test tests/unit.agent-rules.test.mjs   (part of `npm run test`)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, basename } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(ROOT, "src");
const PAGES = join(SRC, "pages");

// Recursively list files under dir whose name ends with one of exts.
function files(dir, exts) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const abs = join(dir, name);
    if (statSync(abs).isDirectory()) out.push(...files(abs, exts));
    else if (exts.some((e) => name.endsWith(e))) out.push(abs);
  }
  return out;
}

const astroFiles = files(SRC, [".astro"]);
const componentFiles = astroFiles.filter((f) => !f.startsWith(PAGES));
const rel = (abs) => relative(ROOT, abs);

// The bodies Astro treats as raw text: <style> and <script>, in the template only
// (the --- frontmatter is TypeScript, where a comment may mention these tags).
function rawBlocks(src, tag) {
  const template = src.replace(/^---\n[\s\S]*?\n---\n/, "").replace(/<!--[\s\S]*?-->/g, "");
  const re = new RegExp(`<${tag}\\b([^>]*)>([\\s\\S]*?)</${tag}>`, "g");
  return [...template.matchAll(re)].map((m) => ({ attrs: m[1], body: m[2] }));
}

// An Astro expression such as {palette.back} or {site_root}: a brace holding only a name.
const EXPR = /\{\s*[A-Za-z_$][\w$]*(\.[\w$]+)*\s*\}/;

test("components and layouts use PascalCase filenames", () => {
  const bad = componentFiles.filter((f) => !/^[A-Z][A-Za-z0-9]*\.astro$/.test(basename(f))).map(rel);
  assert.deepEqual(bad, [], `rename to PascalCase (Vid.astro, DownloadBox.astro), even when the PHP source is lowercase: ${bad.join(", ")}`);
});

test("filekind components take a `file: FileViewData` prop", () => {
  const bad = files(join(SRC, "components", "filekinds"), [".astro"])
    .filter((f) => !/\bfile\s*:\s*FileViewData\b/.test(readFileSync(f, "utf8")))
    .map(rel);
  assert.deepEqual(bad, [], `declare \`interface Props { file: FileViewData }\` (src/lib/fileHelpers.ts), following Img.astro: ${bad.join(", ")}`);
});

test("no {expr} inside <style>: Astro does not interpolate it", () => {
  const bad = [];
  for (const f of astroFiles) {
    for (const { attrs, body } of rawBlocks(readFileSync(f, "utf8"), "style")) {
      if (/set:html/.test(attrs)) continue;
      if (EXPR.test(body)) bad.push(`${rel(f)}: ${body.match(EXPR)[0]}`);
    }
  }
  assert.deepEqual(bad, [], `build the CSS as a string in frontmatter and emit <style set:html={css}> (see colorCss in Layout.astro): ${bad.join("; ")}`);
});

test('<script type="text/template">, is:inline and define:vars bodies come from set:html, not inline {expr}', () => {
  // Astro ships these script bodies as raw text (define:vars implies is:inline), so {name}
  // reaches the page literally.
  const bad = [];
  for (const f of astroFiles) {
    for (const { attrs, body } of rawBlocks(readFileSync(f, "utf8"), "script")) {
      const raw = /type=["']text\/template["']/.test(attrs) || /\b(is:inline|define:vars)\b/.test(attrs);
      if (!raw || /set:html/.test(attrs)) continue;
      if (EXPR.test(body)) bad.push(`${rel(f)}: ${body.match(EXPR)[0]}`);
    }
  }
  assert.deepEqual(bad, [], `the braces ship literally; build the HTML string in frontmatter, escape it, emit with set:html (see dropdownHtml in Header.astro): ${bad.join("; ")}`);
});

test("<script src=...> is:inline (public/ assets are not bundled)", () => {
  const bad = [];
  for (const f of astroFiles) {
    for (const m of readFileSync(f, "utf8").matchAll(/<script\b[^>]*\bsrc=[^>]*>/g)) {
      if (!/\bis:inline\b/.test(m[0])) bad.push(`${rel(f)}: ${m[0]}`);
    }
  }
  assert.deepEqual(bad, [], `add is:inline, or the build tries to bundle the public/ file and fails: ${bad.join("; ")}`);
});

// Drop // and /* */ comments so a comment naming a file does not count as an import.
const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

test("every component and layout is imported somewhere (a green build skips unused ones)", () => {
  // astro build compiles only what a route reaches, so an unused component's render bugs stay invisible.
  const sources = files(SRC, [".astro", ".ts", ".mjs"]).map((f) => [f, stripComments(readFileSync(f, "utf8"))]);
  const imported = (f) => {
    const re = new RegExp(`\\bimport\\b[^;]*?from\\s*["'][^"']*/${basename(f).replace(".", "\\.")}["']`);
    return sources.some(([other, text]) => other !== f && re.test(text));
  };
  const bad = componentFiles.filter((f) => !imported(f)).map(rel);
  assert.deepEqual(bad, [], `import it from a route (or delete it), then build and check its rendered HTML: ${bad.join(", ")}`);
});

test("asset URLs go through assetUrl(), not a literal /directory/ path", () => {
  // The raw-bytes route sits under the site root; a hard-coded /directory/ breaks a sub-path deploy.
  const bad = [];
  for (const f of astroFiles) {
    for (const m of readFileSync(f, "utf8").matchAll(/\b(src|href)\s*=\s*[{"'`]+\/directory\//g)) bad.push(`${rel(f)}: ${m[0]}`);
  }
  assert.deepEqual(bad, [], `build the URL with assetUrl() (src/lib/routing.ts): ${bad.join("; ")}`);
});

test("Listing.astro keeps the PHP partial order", () => {
  const src = readFileSync(join(SRC, "components", "listing", "Listing.astro"), "utf8");
  const order = [
    '<InlineEmbeds embeds={entry.embeds.top}', "<Features ", "<Gallery ",
    '<InlineEmbeds embeds={entry.embeds.middle}', "<FilesAndFolders ", "<Related ",
    '<InlineEmbeds embeds={entry.embeds.bottom}',
  ];
  const at = order.map((s) => src.indexOf(s));
  assert.ok(at.every((i, n) => i >= 0 && (n === 0 || i > at[n - 1])), `keep the upstream order: ${order.join(" > ")}`);
});

test("AGENTS.md keeps its guardrails (anchors)", () => {
  // These are the rules no test can check; deleting one needs a deliberate edit here too.
  const text = readFileSync(join(ROOT, "AGENTS.md"), "utf8");
  const anchors = [
    'Never call a red test "known failing"',
    "A green build does not prove a render",
    "read its built HTML",
    "set:html",
    "npm run preview",
    "Keep markup and CSS classes identical to the PHP output at the pinned upstream commit",
    "Port logic, not design",
    "git show ec8889e",
    "src/lib/contentWalk.ts",
    "the one publication policy",
    "parsed but not enforced",
    "one malformed YAML must not break the build",
    ".env.content",
    "test:a11y:built",
  ];
  const missing = anchors.filter((a) => !text.includes(a));
  assert.deepEqual(missing, [], `restore these AGENTS.md rules, or remove the anchor on purpose: ${missing.join(" | ")}`);
});

test("YAML parsing is lenient: malformed input returns {}", async () => {
  const { parseSubfolioYaml } = await import("../src/loaders/yaml.ts");
  assert.deepEqual(parseSubfolioYaml("a: [\n  b: {"), {});
});
