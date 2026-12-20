/**
 * Unit tests for the share-target URL builder used by the sidebar share block
 * and the sticky mobile share bar. Run via: `npm run test:unit`
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { buildShareLinks } from "../../lib/share-links";

const BASE = "/blog";

test("builds canonical keploy share URLs from a post path", () => {
  const links = buildShareLinks("/technology/what-is-api-testing", BASE);
  assert.equal(links.pageUrl, "https://keploy.io/blog/technology/what-is-api-testing");
  assert.equal(
    links.x,
    "https://twitter.com/share?url=" +
      encodeURIComponent("https://keploy.io/blog/technology/what-is-api-testing"),
  );
  assert.equal(
    links.facebook,
    "https://www.facebook.com/sharer/sharer.php?u=" +
      encodeURIComponent("https://keploy.io/blog/technology/what-is-api-testing"),
  );
  assert.equal(
    links.linkedin,
    "https://www.linkedin.com/shareArticle?url=" +
      encodeURIComponent("https://keploy.io/blog/technology/what-is-api-testing"),
  );
});

test("strips query strings so utm params never leak into shares", () => {
  const links = buildShareLinks(
    "/community/post-slug?utm_source=twitter&utm_campaign=launch",
    BASE,
  );
  assert.equal(links.pageUrl, "https://keploy.io/blog/community/post-slug");
});

test("strips TOC anchors so shares point at the article, not a heading", () => {
  const links = buildShareLinks("/technology/post-slug#setup", BASE);
  assert.equal(links.pageUrl, "https://keploy.io/blog/technology/post-slug");
});

test("keeps a trailing slash and lowercases nothing it was given", () => {
  const links = buildShareLinks("/Technology/Post-Slug/", BASE);
  assert.equal(links.pageUrl, "https://keploy.io/blog/Technology/Post-Slug/");
});

test("works without a basePath (local dev / preview deployments)", () => {
  const links = buildShareLinks("/technology/post-slug");
  assert.equal(links.pageUrl, "https://keploy.io/technology/post-slug");
});
