/**
 * Performance budget harness — Milestone 6, Phase A (the Measurement Gate).
 *
 * Walks the static build in dist/ AFTER `astro build` and reports the byte
 * weight that actually ships: per-page HTML (incl. the inline <style>/<script>
 * repeated on every page), the shared linked assets (CSS/JS) each page pulls,
 * total font bytes broken down by format, total image bytes, and the largest
 * single assets. Prints a table and writes dist/perf-budget.json.
 *
 * WARN-ONLY by the locked milestone decision (plans/complete/milestone6-perf-build-modernization.md, removed; last copy at
 * https://github.com/ryanilano/subfolio-astro/blob/7e180da/plans/complete/milestone6-perf-build-modernization.md,
 * "Budgets: measure, don't block"): soft ceilings are logged as `WARN` lines but
 * this script NEVER exits non-zero. It is a scoreboard, not a CI gate.
 *
 * The JSON it writes is the source of truth for every phase's results block —
 * deltas are read from it, not hand-tallied. Run:  npm run perf
 */
import { readdirSync, readFileSync, statSync, writeFileSync, existsSync } from "node:fs";
import { join, relative, extname } from "node:path";
import { fileURLToPath } from "node:url";

const DIST = fileURLToPath(new URL("../dist", import.meta.url));

// Soft ceilings (bytes). Over-budget logs a WARN line; it never fails the run.
const BUDGETS = {
  "html-page-max": 20 * 1024, // largest single built HTML page
  "css-total": 96 * 1024, // main.css + icons.css combined
  "fonts-total": 620 * 1024, // every weight × every format under fonts/
  "js-linked-total": 240 * 1024, // main.js (jQuery + A17), linked
};
const IMAGE_EXT = /\.(jpe?g|png|gif|webp|avif|svg|ico)$/i;
const FONT_EXT = /\.(woff2?|ttf|eot|otf)$/i;

const KB = (n) => `${(n / 1024).toFixed(1)} KB`;
const sum = (items, pick) => items.reduce((total, item) => total + pick(item), 0);
const bySize = (a, b) => b.bytes - a.bytes;

/** Every file under `dir` as { path, bytes }, path relative to dist/. Dot-entries are skipped:
 * no page refers to them, so they would only add noise to "largest assets". */
function walk(dir) {
  return readdirSync(dir).filter((name) => !name.startsWith(".")).flatMap((name) => {
    const full = join(dir, name);
    const st = statSync(full);
    return st.isDirectory() ? walk(full) : [{ path: relative(DIST, full), bytes: st.size }];
  });
}

/** Page type by markup: a guess for the report, since routing.ts can't read built HTML. */
function classifyPage(html) {
  if (/http-equiv=["']refresh["']/i.test(html)) return "redirect";
  return /id=["']gallery["']/.test(html) ? "listing" : "detail";
}

/** Bytes inside inline <script> (no src) / <style> blocks. */
function inlineBytes(html, tag) {
  const re = new RegExp(`<${tag}(?![^>]*\\bsrc=)[^>]*>([\\s\\S]*?)</${tag}>`, "gi");
  return sum([...html.matchAll(re)], (m) => Buffer.byteLength(m[1], "utf8"));
}

/** Each css/js file a page names, however it is pulled in, once per page. */
function linkedPaths(html) {
  const refs = html.matchAll(/["'(](\/[\w\-./]+\.(?:css|js))(?:\?[^"')]*)?["')]/g);
  return new Set([...refs].map((m) => m[1].replace(/^\//, "")));
}

function readPage({ path, bytes }) {
  const html = readFileSync(join(DIST, path), "utf8");
  return {
    route: "/" + path.replace(/index\.html$/, "").replace(/\/$/, ""),
    bytes,
    type: classifyPage(html),
    inlineJs: inlineBytes(html, "script"),
    inlineCss: inlineBytes(html, "style"),
    links: linkedPaths(html),
  };
}

function typeTotals(pages) {
  const count = pages.length;
  const htmlBytes = sum(pages, (p) => p.bytes);
  const inlineJs = sum(pages, (p) => p.inlineJs);
  const inlineCss = sum(pages, (p) => p.inlineCss);
  return {
    count, htmlBytes, inlineJs, inlineCss,
    htmlBytesAvg: Math.round(htmlBytes / count),
    inlineJsAvg: Math.round(inlineJs / count),
    inlineCssAvg: Math.round(inlineCss / count),
  };
}

function linkedAssets(pages, files) {
  const refs = Map.groupBy(pages.flatMap((p) => [...p.links]), (path) => path);
  return [...refs].map(([path, uses]) => ({
    path,
    bytes: files.find((f) => f.path === path)?.bytes ?? 0,
    type: extname(path).slice(1),
    referencedByPages: uses.length,
  })).sort(bySize);
}

function bytesByExt(files) {
  const groups = Map.groupBy(files, (f) => extname(f.path).slice(1).toLowerCase());
  return Object.fromEntries([...groups].map(([ext, list]) => [ext, sum(list, (f) => f.bytes)]));
}

function buildReport(files) {
  const pages = files.filter((f) => f.path.endsWith(".html")).map(readPage);
  const assets = linkedAssets(pages, files);
  // Everything under fonts/ is a font, SVG fonts included.
  const fonts = files.filter((f) => f.path.startsWith("fonts/") || FONT_EXT.test(f.path));
  const images = files.filter((f) => IMAGE_EXT.test(f.path) && !f.path.startsWith("fonts/"));
  const { route, bytes } = pages.reduce((a, b) => (b.bytes > a.bytes ? b : a), { route: "", bytes: 0 });
  const htmlBytesTotal = sum(pages, (p) => p.bytes);
  const fontsTotal = sum(fonts, (f) => f.bytes);
  const linked = (type) => sum(assets.filter((a) => a.type === type), (a) => a.bytes);
  const actual = {
    "html-page-max": bytes, "css-total": linked("css"), "fonts-total": fontsTotal, "js-linked-total": linked("js"),
  };
  const byType = Map.groupBy(pages, (p) => p.type);
  return {
    generatedAt: new Date().toISOString(),
    distDir: "dist",
    pages: {
      count: pages.length,
      htmlBytesTotal,
      htmlBytesAvg: Math.round(htmlBytesTotal / pages.length),
      largest: { route, bytes },
      byType: Object.fromEntries([...byType].map(([type, list]) => [type, typeTotals(list)])),
    },
    linkedAssets: assets,
    fonts: { totalBytes: fontsTotal, byFormat: bytesByExt(fonts), count: fonts.length },
    images: { totalBytes: sum(images, (f) => f.bytes), byExt: bytesByExt(images), count: images.length },
    largestAssets: files.filter((f) => !f.path.endsWith(".html")).sort(bySize).slice(0, 10),
    budgets: Object.entries(BUDGETS).map(([name, ceiling]) => (
      { name, actual: actual[name], ceiling, status: actual[name] > ceiling ? "WARN" : "OK" }
    )),
  };
}

function printBytes(title, byExt, total) {
  console.log(`\n${title}`);
  const rows = [...Object.entries(byExt).sort((a, b) => b[1] - a[1]), ["total", total]];
  for (const [ext, bytes] of rows) console.log(`  ${ext.padEnd(6)} ${KB(bytes).padStart(10)}`);
}

function print({ pages, linkedAssets: assets, fonts, images, largestAssets, budgets }) {
  const { count, htmlBytesTotal, htmlBytesAvg, largest, byType } = pages;
  console.log("\n=== Perf budget (dist/) ===");
  console.log(
    `pages: ${count}  ·  HTML total ${KB(htmlBytesTotal)}  ·  avg ${KB(htmlBytesAvg)}  ·  largest ${largest.route} ${KB(largest.bytes)}`,
  );
  console.log("\nPage types (HTML + inline, per-page avg):");
  for (const [type, t] of Object.entries(byType)) {
    console.log(
      `  ${type.padEnd(9)} ×${String(t.count).padStart(2)}  html ${KB(t.htmlBytesAvg).padStart(9)}  inline-js ${KB(t.inlineJsAvg).padStart(9)}  inline-css ${KB(t.inlineCssAvg).padStart(9)}`,
    );
  }
  console.log("\nLinked shared assets:");
  for (const a of assets) console.log(`  ${a.path.padEnd(20)} ${KB(a.bytes).padStart(10)}  (×${a.referencedByPages} pages)`);
  printBytes("Fonts by format:", fonts.byFormat, fonts.totalBytes);
  printBytes("Images by ext:", images.byExt, images.totalBytes);
  console.log("\nLargest assets:");
  for (const a of largestAssets) console.log(`  ${KB(a.bytes).padStart(10)}  ${a.path}`);
  console.log("\nBudgets (warn-only):");
  for (const b of budgets) {
    const tag = b.status === "WARN" ? "WARN" : "ok  ";
    console.log(`  [${tag}] ${b.name.padEnd(16)} ${KB(b.actual).padStart(10)} / ${KB(b.ceiling)}`);
  }
}

if (existsSync(DIST)) {
  const report = buildReport(walk(DIST));
  writeFileSync(join(DIST, "perf-budget.json"), JSON.stringify(report, null, 2));
  print(report);
  console.log(`\nWrote dist/perf-budget.json`);
} else {
  console.error("[perf-budget] dist/ not found — run `npm run build` first.");
}
