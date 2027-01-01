/**
 * Unit tests for getAllPosts pagination (lib/api).
 *
 * Run via: `npm run test:unit`
 *
 * The GraphQL query previously omitted pageInfo, so data.posts.pageInfo was
 * undefined and the pagination loop exited after the first 50-post page.
 * These tests mock global fetch and verify every page is walked.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { getAllPosts } from "../../lib/api";

function mockFetchPages(pages: Array<{ edges?: any[]; pageInfo?: any }>) {
  const calls: any[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (_url: any, init: any) => {
    const body = JSON.parse(init.body);
    calls.push(body);
    const page = pages[calls.length - 1] ?? { edges: [] };
    return {
      json: async () => ({ data: { posts: page } }),
    };
  }) as any;
  return {
    calls,
    restore: () => {
      globalThis.fetch = originalFetch;
    },
  };
}

const edge = (slug: string) => ({
  node: { title: slug, excerpt: "", slug, date: "2026-01-01", postId: slug },
});

test("getAllPosts: requests pageInfo and follows endCursor across pages", async () => {
  const mock = mockFetchPages([
    {
      edges: [edge("post-1"), edge("post-2")],
      pageInfo: { hasNextPage: true, endCursor: "cursor-1" },
    },
    {
      edges: [edge("post-3")],
      pageInfo: { hasNextPage: false, endCursor: "cursor-2" },
    },
  ]);

  try {
    const result = await getAllPosts();
    assert.deepEqual(
      result.edges.map((e: any) => e.node.slug),
      ["post-1", "post-2", "post-3"],
    );
    assert.equal(mock.calls.length, 2);
    assert.match(mock.calls[0].query, /pageInfo\s*\{\s*hasNextPage\s*endCursor\s*\}/);
    assert.equal(mock.calls[0].variables.after, null);
    assert.equal(mock.calls[1].variables.after, "cursor-1");
  } finally {
    mock.restore();
  }
});

test("getAllPosts: tolerates missing edges without throwing or looping forever", async () => {
  const mock = mockFetchPages([
    { pageInfo: { hasNextPage: false, endCursor: null } },
  ]);

  try {
    const result = await getAllPosts();
    assert.deepEqual(result.edges, []);
    assert.equal(mock.calls.length, 1);
  } finally {
    mock.restore();
  }
});

test("getAllPosts: stops when hasNextPage is true but endCursor is missing", async () => {
  const mock = mockFetchPages([
    {
      edges: [edge("only-page")],
      pageInfo: { hasNextPage: true, endCursor: null },
    },
  ]);

  try {
    const result = await getAllPosts();
    assert.equal(result.edges.length, 1);
    assert.equal(mock.calls.length, 1);
  } finally {
    mock.restore();
  }
});
