/**
 * A11y gate — axe-core run against the built static site (the real contract).
 *
 * Serves dist/ over a tiny static HTTP server (so absolute /css/main.css and
 * /js/main.js resolve — axe needs real rendered CSS for contrast/visibility
 * rules; file:// would not work), drives each representative route in headless
 * Chromium, and asserts zero WCAG 2.0/2.1 A+AA violations.
 *
 * Prereq: a fresh build. Run via `npm run test:a11y` (build → this), or:
 *   npm run build && node --test tests/a11y.axe.test.mjs
 *
 * Also what the header does in a browser (public/js/main.js).
 *
 * Complements the pure-node palette check in a11y.contrast.test.mjs.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, statSync } from "node:fs";
import { join, extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { AxeBuilder } from "@axe-core/playwright";

const DIST = resolve(fileURLToPath(new URL("../dist", import.meta.url)));

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".xml": "application/xml",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

/** Resolve a request path to an on-disk file under dist/ (dir → index.html). */
function resolveFile(urlPath) {
  let rel = decodeURIComponent(urlPath.split("?")[0]).replace(/^\/+/, "");
  let abs = join(DIST, rel);
  if (rel === "" || (existsSync(abs) && statSync(abs).isDirectory())) {
    abs = join(abs, "index.html");
  } else if (!existsSync(abs) && existsSync(join(DIST, rel, "index.html"))) {
    abs = join(DIST, rel, "index.html");
  }
  return abs;
}

let server;
let baseUrl;
let browser;
let context;

before(async () => {
  assert.ok(
    existsSync(join(DIST, "index.html")),
    "dist/ not built — run `npm run build` first (or use `npm run test:a11y`)",
  );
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
  context = await browser.newContext();
});

after(async () => {
  await context?.close();
  await browser?.close();
  await new Promise((r) => server.close(r));
});

// Representative route per route-kind (listing / embeds / gallery / file detail
// / .site / .oplx / .rss). Mirrors the set proven in smoke.routes.test.mjs.
const ROUTES = [
  "",
  "01_embedding_text_images",
  "00_thumbnails",
  "03_featuring_content",
  "markdown_cheat_sheet.txt",
  "04_html_prototype/04_html_prototype.site",
  "08_project_plan.oplx",
  "05 display rss feed",
];

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

for (const route of ROUTES) {
  test(`no WCAG A/AA violations: "${route || "/"}"`, async () => {
    const page = await context.newPage();
    try {
      const url = `${baseUrl}/${route.split("/").map(encodeURIComponent).join("/")}`;
      const resp = await page.goto(url, { waitUntil: "networkidle" });
      assert.ok(resp?.ok(), `failed to load ${url} (status ${resp?.status()})`);

      const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();

      const summary = violations
        .map((v) => `  [${v.impact}] ${v.id}: ${v.help} (${v.nodes.length} node(s))\n` +
          v.nodes.slice(0, 3).map((n) => `      ${n.target.join(" ")}`).join("\n"))
        .join("\n");
      assert.equal(
        violations.length,
        0,
        `${violations.length} axe violation(s) on "${route || "/"}":\n${summary}`,
      );
    } finally {
      await page.close();
    }
  });
}

test("left and right arrows open the previous and next item, unless the key belongs to something else", async () => {
  const page = await context.newPage();
  try {
    const slide = (file) => `${baseUrl}/06%20slideshow.slide/slideshow.slide/${file}`;
    await page.goto(`${slide("example.jpg")}/`);
    // The script marks the arrow with "hover" at once, before it leaves the page.
    const ignored = async (what) => assert.equal(await page.locator(".header__navigation .hover").count(), 0, what);
    await page.evaluate(() => document.querySelector("#content").insertAdjacentHTML("beforeend", "<input><audio controls></audio>"));
    for (const own of ["#content input", "#content audio"]) {
      await page.locator(own).last().focus();
      await page.keyboard.press("ArrowRight");
      await ignored(`ArrowRight inside ${own} left the page`);
    }
    await page.evaluate(() => document.activeElement.blur());
    // Sent as events: Alt+ArrowRight is also the browser's own "forward".
    for (const modifier of ["shiftKey", "ctrlKey", "altKey", "metaKey"]) {
      await page.evaluate((held) => document.body.dispatchEvent(new KeyboardEvent("keydown", { keyCode: 39, bubbles: true, [held]: true })), modifier);
      await ignored(`ArrowRight with ${modifier} left the page`);
    }
    // A picture wider than the window, clicked to its full size, scrolls instead.
    await page.setViewportSize({ width: 400, height: 800 });
    await page.locator(".detailIMG").click();
    const scrollLeft = () => page.locator("#content-outer").evaluate((box) => box.scrollLeft);
    const scrolled = async (key) => {
      await page.keyboard.press(key);
      await page.waitForTimeout(300); // time for a scroll of the browser's own, which must not add to ours
      return scrollLeft();
    };
    assert.deepEqual([await scrolled("ArrowRight"), await scrolled("ArrowRight"), await scrolled("ArrowLeft")], [40, 80, 40]);
    // Chromium would scroll for a real key anyway, Firefox would not. No browser does for a sent event.
    await page.evaluate(() => document.body.dispatchEvent(new KeyboardEvent("keydown", { keyCode: 39, bubbles: true })));
    assert.equal(await scrollLeft(), 80, "the script itself does not scroll the picture");
    await ignored("an arrow key on a full-size picture left the page");
    await page.locator(".detailIMG").click();
    await page.keyboard.press("ArrowRight");
    await page.waitForURL(/example\.png\/?$/, { timeout: 5000 });
    await page.keyboard.press("ArrowLeft");
    await page.waitForURL(/example\.jpg\/?$/, { timeout: 5000 });
  } finally {
    await page.close();
  }
});
