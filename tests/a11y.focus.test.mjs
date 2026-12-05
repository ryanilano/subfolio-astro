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

// A directory request serves its index.html
function resolveFile(urlPath) {
  const rel = decodeURIComponent(urlPath.split("?")[0]).replace(/^\/+/, "");
  const abs = join(DIST, rel);
  return rel === "" || (existsSync(abs) && statSync(abs).isDirectory()) ? join(abs, "index.html") : abs;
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
  await new Promise((ok, fail) => server.once("error", fail).listen(0, "127.0.0.1", ok));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch();
  // iPhone-class viewport: below the 639px breakpoint where the breadcrumb bar is fixed
  context = await browser.newContext({ viewport: { width: 390, height: 844 } });
});

after(async () => {
  await context?.close();
  await browser?.close();
  // before() can fail ahead of the server starting (no build): only close a live one
  if (server?.listening) await new Promise((r) => server.close(r));
});

// A listing, a gallery and a file detail page: the three cases the card reproduced.
const ROUTES = ["", "00_thumbnails", "markdown_cheat_sheet.txt"];

for (const route of ROUTES) {
  test(`skip link is not hidden under the fixed header at 390px: "${route || "/"}"`, async () => {
    const page = await context.newPage();
    // Any CSS or JS that fails to load would make the hit test pass for the wrong reason
    const failed = [];
    page.on("response", (r) => { if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`); });
    page.on("requestfailed", (r) => failed.push(`failed ${r.url()}`)); // network-level failures
    try {
      const resp = await page.goto(`${baseUrl}/${encodeURIComponent(route)}`, { waitUntil: "networkidle" });
      assert.ok(resp?.ok(), `failed to load "${route}"`);
      await page.keyboard.press("Tab");

      // Runs in the page: which element is drawn on top at the link's centre?
      const result = await page.evaluate(() => {
        const link = document.activeElement;
        const r = link.getBoundingClientRect();
        const x = r.left + r.width / 2, y = r.top + r.height / 2;
        const top = document.elementFromPoint(x, y);
        // Every layer at that point: the fixed bar must be one of them, drawn under the link
        const stack = document.elementsFromPoint(x, y);
        const linkAt = stack.indexOf(link);
        const fixedAt = stack.findIndex((el) => getComputedStyle(el).position === "fixed");
        return {
          overlapsFixed: fixedAt !== -1,
          aboveFixed: linkAt !== -1 && linkAt < fixedAt,
          isSkip: link.classList.contains("skip-link"),
          onScreen: r.bottom > 0 && r.top < window.innerHeight,
          covered: !(top === link || link.contains(top)),
          topEl: top ? `${top.tagName.toLowerCase()}.${[...top.classList].join(".")}` : "none",
        };
      });
      assert.deepEqual(failed, [], "subresources failed to load");
      assert.ok(result.isSkip, "first Tab did not focus the skip link");
      // Proves the case is real: a fixed header sits at the link's centre at this width
      assert.ok(result.overlapsFixed, "no fixed header under the skip link: the test no longer covers #418");
      assert.ok(result.onScreen, "focused skip link is off screen");
      assert.ok(!result.covered, `focused skip link is covered by ${result.topEl}`);
      assert.ok(result.aboveFixed, "focused skip link is not stacked above the fixed header");
    } finally {
      await page.close();
    }
  });
}
