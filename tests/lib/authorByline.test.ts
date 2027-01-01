/**
 * Unit tests for matching a post byline to an author page (authorByline.ts).
 * Run via: `npm run test:unit`.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { bylineNameForSlug } from "../../utils/authorByline";

test("a co-written byline names each author on their own page", () => {
  const byline = "Ann Lee, Bob Ray";
  assert.equal(bylineNameForSlug(byline, "ann-lee"), "Ann Lee");
  assert.equal(bylineNameForSlug(byline, "bob-ray"), "Bob Ray");
  assert.equal(bylineNameForSlug(byline, "ann-lee-bob-ray"), byline);
});

test("other authors, empty slugs and missing bylines don't match", () => {
  assert.equal(bylineNameForSlug("Ann Lee", "ann"), null);
  assert.equal(bylineNameForSlug("Ann Lee,", ""), null);
  assert.equal(bylineNameForSlug(null, "ann-lee"), null);
});
