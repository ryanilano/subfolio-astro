/**
 * Smoke test: the rendered HTML carries no Astro interpolation leftovers.
 *
 * A green `astro build` does not prove a render. These two failure modes ship
 * silently, so every page in dist/ is checked (build first).
 *
 * Run:  npm run build && npm run test
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { DIST } from "./_dist.mjs";

const RAW = join(DIST, "directory"); // dist/directory/ holds raw content bytes, not rendered pages

function htmlFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const abs = join(dir, name);
    if (statSync(abs).isDirectory()) {
      if (abs !== RAW) out.push(...htmlFiles(abs));
    } else if (name.endsWith(".html")) out.push(abs);
  }
  return out;
}

const pages = htmlFiles(DIST);

// Our own markup only: drop code samples and RSS items, whose text comes from the
// author or a live feed and may legitimately contain "&amp;lt;" or "{name}".
const ownMarkup = (f) =>
  readFileSync(f, "utf8")
    .replace(/<(pre|code)\b[\s\S]*?<\/\1>/g, "")
    .replace(/<ul class="rss">[\s\S]*?<\/ul>/g, "");

test("dist has rendered pages to check", () => {
  assert.ok(pages.length > 10, `expected built pages in ${DIST}; run npm run build first`);
});

test("no double-escaped entities (&amp;mdash; and friends)", () => {
  const bad = [];
  for (const f of pages) {
    const m = ownMarkup(f).match(/&amp;(#\d+|#x[0-9a-f]+|[a-z]+\d*);/i);
    if (m) bad.push(`${relative(DIST, f)}: ${m[0]}`);
  }
  assert.deepEqual(bad, [], `Astro escapes {expr} in markup; put the literal character (—) in the string, not an entity: ${bad.join("; ")}`);
});

test("no leftover {expr} in rendered HTML", () => {
  // Catches {site_root} shipped from <script type="text/template"> or <style>, which Astro never interpolates.
  const bad = [];
  for (const f of pages) {
    const m = ownMarkup(f).match(/\{[A-Za-z_$][\w$]*(\.[\w$]+)*\}/);
    if (m) bad.push(`${relative(DIST, f)}: ${m[0]}`);
  }
  assert.deepEqual(bad, [], `build the string in frontmatter and emit it with set:html: ${bad.join("; ")}`);
});
