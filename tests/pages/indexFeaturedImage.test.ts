/**
 * Regression test for keploy/keploy#3577: deleting a post's featured image
 * in WordPress returns `featuredImage: { node: null }`, and the technology /
 * community index pages crashed the whole page render with
 * `TypeError: Cannot read properties of null (reading 'sourceUrl')`.
 *
 * The crash was `heroPost?.featuredImage?.node.sourceUrl` — the chain guards
 * `featuredImage` but not `node`, so a null/undefined node throws. The fix
 * is `?.node?.sourceUrl`, which yields `undefined`; Meta already falls back
 * to HOME_OG_IMAGE_URL for a falsy featuredImage, so no other change is
 * needed downstream.
 *
 * Run via: `npm run test:unit`
 *
 * The page components are invoked as plain functions rather than rendered:
 * the throw happens while evaluating the component body's Layout props, and
 * rendering the returned tree would additionally need a mounted Next router.
 * tsx also compiles JSX to classic `React.createElement` (tsconfig keeps
 * `"jsx": "preserve"` for Next), so React is injected globally for the
 * pages' module scope.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";

(globalThis as any).React = React;

const pageProps = (featuredImage: any) => ({
  allPosts: {
    edges: [
      {
        node: {
          title: "Post without cover",
          slug: "post-without-cover",
          excerpt: "hello world",
          date: "2026-01-01",
          featuredImage,
          ppmaAuthorName: "Tester",
        },
      },
    ],
    pageInfo: { hasNextPage: false, endCursor: null },
  },
  preview: false,
});

test("index pages survive a hero post with featuredImage.node === null (#3577)", async () => {
  const { default: TechnologyIndex } = await import("../../pages/technology/index");
  const { default: CommunityIndex } = await import("../../pages/community/index");

  for (const [name, Page] of [
    ["technology", TechnologyIndex],
    ["community", CommunityIndex],
  ] as const) {
    const el: any = (Page as any)(pageProps({ node: null }));
    assert.equal(
      el.props.featuredImage,
      undefined,
      `${name} index must pass an undefined featuredImage (Meta fallback), not throw`,
    );
  }
});

test("index pages survive featuredImage without a node", async () => {
  const { default: TechnologyIndex } = await import("../../pages/technology/index");
  const el: any = (TechnologyIndex as any)(pageProps({}));
  assert.equal(el.props.featuredImage, undefined);
});

test("a present featured image still reaches Layout unchanged", async () => {
  const { default: TechnologyIndex } = await import("../../pages/technology/index");
  const el: any = (TechnologyIndex as any)(
    pageProps({ node: { sourceUrl: "https://cdn.keploy.io/cover.png" } }),
  );
  assert.equal(el.props.featuredImage, "https://cdn.keploy.io/cover.png");
});
