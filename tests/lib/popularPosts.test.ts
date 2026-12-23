/**
 * Unit tests for pickPopularPosts (lib/popular-posts).
 *
 * The "Most Popular" sidebar has no real popularity metric to read from
 * WordPress, so it is fed recent posts per category and this helper decides
 * what is shown: dedupe, drop the post being read, cap the list, and pick a
 * tag (falling back to category) as the secondary label.
 *
 * Run via: `npm run test:unit`
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { pickPopularPosts } from "../../lib/popular-posts";

const node = (overrides: Record<string, any> = {}) => ({
  title: "A post",
  slug: "a-post",
  featuredImage: { node: { sourceUrl: "https://wp.keploy.io/a.webp" } },
  tags: { edges: [{ node: { name: "testing" } }] },
  categories: { edges: [{ node: { name: "Technology" } }] },
  ...overrides,
});

test("maps posts to sidebar items with href, thumbnail and tag label", () => {
  const items = pickPopularPosts([node()], { category: "technology" });
  assert.deepEqual(items, [
    {
      slug: "a-post",
      title: "A post",
      href: "/technology/a-post",
      imageUrl: "https://wp.keploy.io/a.webp",
      label: "testing",
    },
  ]);
});

test("drops the post being read and dedupes repeated slugs", () => {
  const items = pickPopularPosts(
    [
      node({ slug: "current", title: "Current" }),
      node({ slug: "keep", title: "Keep" }),
      node({ slug: "keep", title: "Keep again" }),
    ],
    { category: "community", excludeSlug: "current" }
  );
  assert.deepEqual(
    items.map((item) => item.slug),
    ["keep"]
  );
});

test("caps the list at limit (default 4)", () => {
  const nodes = Array.from({ length: 8 }, (_, i) =>
    node({ slug: `post-${i}`, title: `Post ${i}` })
  );
  assert.equal(pickPopularPosts(nodes, { category: "technology" }).length, 4);
  assert.equal(
    pickPopularPosts(nodes, { category: "technology", limit: 2 }).length,
    2
  );
});

test("skips null nodes and posts without slug or title", () => {
  const items = pickPopularPosts(
    [null as any, node({ slug: "" }), node({ title: "" }), node({ slug: "ok" })],
    { category: "technology" }
  );
  assert.deepEqual(
    items.map((item) => item.slug),
    ["ok"]
  );
});

test("falls back to the first category as label, and to no label", () => {
  const [withCategory] = pickPopularPosts(
    [node({ tags: { edges: [] } })],
    { category: "technology" }
  );
  assert.equal(withCategory.label, "Technology");

  const [withoutAnything] = pickPopularPosts(
    [node({ tags: undefined, categories: undefined })],
    { category: "technology" }
  );
  assert.equal(withoutAnything.label, undefined);
});

test("omits the thumbnail when WordPress has no image", () => {
  const [item] = pickPopularPosts(
    [node({ featuredImage: null })],
    { category: "technology" }
  );
  assert.equal(item.imageUrl, undefined);
});

test("returns an empty list for missing input", () => {
  assert.deepEqual(pickPopularPosts(undefined, { category: "technology" }), []);
  assert.deepEqual(pickPopularPosts(null, { category: "technology" }), []);
});
