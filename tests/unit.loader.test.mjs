/**
 * What the loader stores for a folder, unit tests, no site build needed.
 *
 * Run:  node --test tests/unit.loader.test.mjs   (also part of `npm run test`)
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { plan } from "../src/lib/routing.ts";
import { subfolioLoader } from "../src/loaders/index.ts";

let tmp;
before(() => {
  tmp = mkdtempSync(join(tmpdir(), "subfolio-loader-"));
});
after(() => rmSync(tmp, { recursive: true, force: true }));

/** Entries by path, for a content folder made of `files` ({ path: bytes }). */
async function load(name, files) {
  const contentDir = join(tmp, name);
  for (const [path, bytes] of Object.entries(files)) {
    mkdirSync(join(contentDir, path, ".."), { recursive: true });
    writeFileSync(join(contentDir, path), bytes);
  }
  const entries = new Map();
  const store = { clear: () => entries.clear(), set: ({ id, data }) => entries.set(id, data) };
  const filekindsPath = fileURLToPath(new URL("../config/filekinds.yml", import.meta.url));
  await subfolioLoader({ contentDir, filekindsPath }).load({ store, logger: { info() {} } });
  return entries;
}

test("a .slide folder opens at its first file with a page, or stays a listing", async () => {
  const entries = await load("slides", {
    "show.slide/1.link": "url: https://example.com",
    "show.slide/2.pop": "url: https://example.com",
    "show.slide/3.txt": "three",
    "links.slide/1.link": "url: https://example.com",
    "mixed.slide/a folder/1.txt": "one",
    "mixed.slide/b.txt": "b",
  });
  const target = Object.fromEntries(entries.get(".").folders.map((f) => [f.path, f.slideTarget]));
  assert.deepEqual(target, { "show.slide": "show.slide/3.txt", "links.slide": null, "mixed.slide": "mixed.slide/b.txt" });

  const pages = new Map(plan([...entries.values()]).map(({ rel, page }) => [rel, page]));
  assert.deepEqual(pages.get("show.slide"), { page: "redirect", to: "/show.slide/3.txt" });
  assert.equal(pages.get("links.slide").page, "listing");
});
