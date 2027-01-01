/**
 * What the built site publishes — unit tests, no site build needed.
 *
 * 1. Astro copies public/ into dist/ untouched, so a dot-prefixed file placed
 *    under public/ (a .gitignore inside a mirrored folder, a .DS_Store) or a
 *    -access file would ship. sweepUnpublishable() removes every dot-prefixed
 *    and -access file and folder from
 *    the build output after the build, keeping the root /.well-known/ and
 *    /.nojekyll (README "What never publishes").
 * 2. Every theme's site_favicon_url points at a file that public/ actually
 *    ships, so the <link rel="icon"> on every page resolves. A logo or favicon
 *    on another site keeps its address.
 *
 * Run:  node --test tests/unit.dist-publish.test.mjs   (also part of `npm run test`)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sweepUnpublishable } from "../src/lib/distSweep.ts";
import { themeUrl } from "../src/lib/routing.ts";
import { parseSubfolioYaml } from "../src/loaders/yaml.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

test("sweepUnpublishable removes dot and -access entries at any depth, keeps root .well-known and .nojekyll", () => {
  const dist = mkdtempSync(join(tmpdir(), "subfolio-dist-sweep-"));
  try {
    mkdirSync(join(dist, "original-2015", "directory"), { recursive: true });
    writeFileSync(join(dist, "original-2015", "directory", ".gitignore"), "*\n");
    writeFileSync(join(dist, "original-2015", "directory", "index.html"), "<p>kept</p>");
    writeFileSync(join(dist, ".DS_Store"), "x");
    mkdirSync(join(dist, "a", ".git", "objects"), { recursive: true });
    writeFileSync(join(dist, "a", ".git", "objects", "x"), "x");
    writeFileSync(join(dist, "a", "page.html"), "<p>kept</p>");
    mkdirSync(join(dist, ".well-known"), { recursive: true });
    writeFileSync(join(dist, ".well-known", "security.txt"), "Contact: x");
    writeFileSync(join(dist, ".nojekyll"), "");
    writeFileSync(join(dist, "a", ".nojekyll"), "");
    writeFileSync(join(dist, "original-2015", "directory", "-access"), "users: [a]");
    writeFileSync(join(dist, "a", "-ACCESS.txt"), "groups: [b]");

    const removed = sweepUnpublishable(dist);

    assert.deepEqual(removed.sort(), [".DS_Store", "a/-ACCESS.txt", "a/.git", "a/.nojekyll", "original-2015/directory/-access", "original-2015/directory/.gitignore"]);
    assert.ok(!existsSync(join(dist, "original-2015", "directory", ".gitignore")));
    assert.ok(!existsSync(join(dist, ".DS_Store")));
    assert.ok(!existsSync(join(dist, "a", ".git")));
    assert.ok(existsSync(join(dist, "original-2015", "directory", "index.html")));
    assert.ok(existsSync(join(dist, "a", "page.html")));
    assert.ok(existsSync(join(dist, ".well-known", "security.txt")));
    assert.ok(existsSync(join(dist, ".nojekyll")), "root .nojekyll is kept for GitHub Pages");
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test("sweepUnpublishable on a clean build removes nothing", () => {
  const dist = mkdtempSync(join(tmpdir(), "subfolio-dist-sweep-"));
  try {
    writeFileSync(join(dist, "index.html"), "<p>kept</p>");
    assert.deepEqual(sweepUnpublishable(dist), []);
    assert.deepEqual(readdirSync(dist), ["index.html"]);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test("every theme's site_favicon_url is a file public/ ships", () => {
  const themesDir = join(ROOT, "config", "themes");
  for (const theme of readdirSync(themesDir)) {
    const optionsPath = join(themesDir, theme, "options.yml");
    if (!existsSync(optionsPath)) continue;
    // Same lenient parser site.ts reads theme options with (legacy Spyc "key:>").
    const url = parseSubfolioYaml(readFileSync(optionsPath, "utf8")).site_favicon_url;
    if (!url) continue; // commented out = no favicon, which is allowed
    if (/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(String(url))) continue; // absolute URL, not served from public/
    const rel = String(url).split("?")[0].replace(/^\//, "");
    assert.ok(
      existsSync(join(ROOT, "public", rel)),
      `theme "${theme}": site_favicon_url ${url} is not in public/ (404 on every page)`,
    );
  }
});

test("a full web address as logo or favicon goes out as written", () => {
  for (const url of ["https://cdn.example.com/a.png?size=32", "HTTPS://example.com/a.png", "http://example.com/a.png", "//cdn.example.com/a.png"]) {
    assert.equal(themeUrl(url), url, "logo");
    assert.equal(themeUrl(url, "?v=2"), url, "favicon");
  }
  assert.equal(themeUrl("/images/logo.png"), "/images/logo.png");
  assert.equal(themeUrl("images/favicon.ico", "?v=2"), "/images/favicon.ico?v=2");
});
