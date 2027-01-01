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
import { defaultOptions } from "../src/lib/site.ts";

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
    // At full size in a window wide enough for it there is nothing to scroll: the keys keep their job.
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.locator(".detailIMG").click();
    assert.ok(await page.locator("body.img__full").count(), "the picture is not at full size");
    await page.keyboard.press("ArrowRight");
    await page.waitForURL(/example\.png\/?$/, { timeout: 5000 });
    await page.keyboard.press("ArrowLeft");
    await page.waitForURL(/example\.jpg\/?$/, { timeout: 5000 });
  } finally {
    await page.close();
  }
});

test("the collapse link hides the logo, by mouse and by keyboard, and a reload keeps it hidden", async () => {
  const page = await context.newPage();
  try {
    await page.goto(`${baseUrl}/`);
    const link = page.getByRole("link", { name: "Collapse Header" });
    if (!defaultOptions.display_collapse_header || !defaultOptions.display_header) {
      assert.equal(await link.count(), 0, "the theme turns the link off");
      return;
    }
    const logoShows = () => page.locator("#logo").evaluate((logo) => logo.getBoundingClientRect().bottom > 0);
    // The theme slides the logo away, so wait for the end of that.
    const slideEnds = () => page.locator(".header__logo").evaluate((logo) => Promise.all(logo.getAnimations().map((a) => a.finished)));
    const expanded = () => link.getAttribute("aria-expanded");
    const logoTakesFocus = () => page.locator("#logo a").evaluate((logo) => { logo.focus(); return document.activeElement === logo; });
    assert.equal(await expanded(), "true");
    await link.click();
    await slideEnds();
    assert.equal(await logoShows(), false, "a click left the logo in view");
    assert.equal(await logoTakesFocus(), false, "the hidden logo takes the focus");
    assert.equal(await expanded(), "false");
    await page.reload();
    assert.equal(await logoShows(), false, "a reload brought the logo back");
    assert.equal(await logoTakesFocus(), false, "the hidden logo takes the focus after a reload");
    assert.equal(await expanded(), "false", "after a reload");
    await page.keyboard.press("Tab"); // a key press first, so that the focus shows its ring
    await link.focus();
    assert.notEqual(await link.evaluate((a) => getComputedStyle(a).outlineColor), "rgba(0, 0, 0, 0)", "the focus ring is transparent");
    await page.keyboard.press("Enter");
    await slideEnds();
    assert.equal(await logoShows(), true, "Enter did not bring the logo back");
    assert.equal(await logoTakesFocus(), true, "the logo no longer takes the focus");
    assert.equal(await expanded(), "true");

    // A text logo makes a lower row than an image: the breadcrumb must not go up past the top.
    await page.locator("#logo a").evaluate((logo) => { logo.textContent = "Subfolio"; });
    await link.click();
    await slideEnds();
    const top = (selector) => page.locator(selector).evaluate((e) => e.getBoundingClientRect().top);
    const gap = (await top(".header__breadcrumb")) - (await top(".header"));
    assert.ok(Math.abs(gap) < 1, `the breadcrumb is ${gap}px from the top`); // jQuery rounds the height
  } finally {
    await page.close();
  }
});
