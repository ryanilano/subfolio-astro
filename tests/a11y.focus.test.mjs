/**
 * Focus Not Obscured (WCAG 2.2 SC 2.4.11) for the skip link at phone width.
 *
 * axe does not check whether a focused element is covered by another layer, so this
 * test does it directly: at 390x844 it Tabs once, confirms "Skip to content" has focus,
 * then hit-tests the centre of the link. The top element there must be the link itself
 * (or its text), not the fixed mobile breadcrumb bar (Fleet #418).
 *
 * Prereq: a fresh build. Run via `npm run test:a11y` (build, then this), or:
 *   npm run build && node --test tests/a11y.focus.test.mjs
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, statSync } from "node:fs";
import { join, extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const DIST = resolve(fileURLToPath(new URL("../dist", import.meta.url)));
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
};

// dir -> index.html, same lookup as a11y.axe.test.mjs
function resolveFile(urlPath) {
  const rel = decodeURIComponent(urlPath.split("?")[0]).replace(/^\/+/, "");
  let abs = join(DIST, rel);
  if (rel === "" || (existsSync(abs) && statSync(abs).isDirectory())) abs = join(abs, "index.html");
  else if (!existsSync(abs) && existsSync(join(DIST, rel, "index.html"))) abs = join(DIST, rel, "index.html");
  return abs;
}

let server, baseUrl, browser, context;

before(async () => {
  assert.ok(existsSync(join(DIST, "index.html")), "dist/ not built: run `npm run build` first");
  server = createServer(async (req, res) => {
    try {
      const file = resolveFile(req.url);
      const body = await readFile(file);
      res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" });
      res.end(body);
    } catch {
      res.writeHead(404).end("not found");
    }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch();
  // iPhone-class viewport: below the 639px breakpoint where the breadcrumb bar is fixed
  context = await browser.newContext({ viewport: { width: 390, height: 844 } });
});

after(async () => {
  await context?.close();
  await browser?.close();
  await new Promise((r) => server.close(r));
});

// A listing, a gallery and a file detail page: the three cases the card reproduced.
const ROUTES = ["", "00_thumbnails", "markdown_cheat_sheet.txt"];

for (const route of ROUTES) {
  test(`skip link is not hidden under the fixed header at 390px: "${route || "/"}"`, async () => {
    const page = await context.newPage();
    try {
      const resp = await page.goto(`${baseUrl}/${encodeURIComponent(route)}`, { waitUntil: "networkidle" });
      assert.ok(resp?.ok(), `failed to load "${route}"`);
      await page.keyboard.press("Tab");

      // Runs in the page: which element is drawn on top at the link's centre?
      const result = await page.evaluate(() => {
        const link = document.activeElement;
        const r = link.getBoundingClientRect();
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return {
          isSkip: link.classList.contains("skip-link"),
          onScreen: r.bottom > 0 && r.top < window.innerHeight,
          covered: !(top === link || link.contains(top)),
          topEl: top ? `${top.tagName.toLowerCase()}.${[...top.classList].join(".")}` : "none",
        };
      });
      assert.ok(result.isSkip, "first Tab did not focus the skip link");
      assert.ok(result.onScreen, "focused skip link is off screen");
      assert.ok(!result.covered, `focused skip link is covered by ${result.topEl}`);
    } finally {
      await page.close();
    }
  });
}
