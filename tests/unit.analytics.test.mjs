/**
 * The Google tag address Layout.astro emits (src/lib/analytics.ts). CI never
 * sets a GA code, so the dist smoke tests cannot see this path.
 *
 * Run:  node --test tests/unit.analytics.test.mjs   (part of `npm run test`)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { googleTagSrc } from "../src/lib/analytics.ts";

test("no GA code: no script", () => {
  assert.equal(googleTagSrc(""), null);
});

test("a G- ID gives Google's tag script", () => {
  assert.equal(googleTagSrc("G-TEST123"), "https://www.googletagmanager.com/gtm.js?id=G-TEST123");
});

test("a retired UA- code gives one warning naming G-, and no script", (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  assert.equal(googleTagSrc("UA-12345-6"), null);
  assert.equal(warn.mock.callCount(), 1);
  assert.match(warn.mock.calls[0].arguments[0], /"G-"/);
});

test("quotes and </script> in the code cannot break out of the address", () => {
  const code = 'G-1"></script><script>alert(1)</script>&x=';
  const src = googleTagSrc(code);
  assert.doesNotMatch(src, /["<>&]/);
  assert.equal(new URL(src).searchParams.get("id"), code);
});
