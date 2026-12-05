/**
 * The Google Analytics tracker body Layout.astro emits with set:html
 * (src/lib/analytics.ts). CI never sets a GA code, so the dist smoke tests
 * cannot see this path.
 *
 * Run:  node --test tests/unit.analytics.test.mjs   (part of `npm run test`)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { gaTrackerJs } from "../src/lib/analytics.ts";

test("no GA code: no tracker body", () => {
  assert.equal(gaTrackerJs(""), "");
});

test("a GA code renders the upstream tracker call with single braces", () => {
  const js = gaTrackerJs("UA-12345-6");
  assert.match(js, /_gat\._getTracker\("UA-12345-6"\);/);
  assert.match(js, /try \{[\s\S]*pageTracker\._trackPageview\(\);[\s\S]*\} catch\(err\) \{\}/);
  assert.doesNotMatch(js, /\{\{|\}\}|\{google_analytics_code\}/);
});

test("quotes and </script> in the code cannot break out of the string or the element", () => {
  const js = gaTrackerJs('UA-1"); alert(1); ("</script><b>');
  assert.doesNotMatch(js, /<\/script/i);
  // The argument is one JS string literal that decodes back to the input.
  const arg = js.match(/_getTracker\((.*)\);/)[1];
  assert.equal(JSON.parse(arg), 'UA-1"); alert(1); ("</script><b>');
});
