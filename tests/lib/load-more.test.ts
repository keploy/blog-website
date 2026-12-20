/**
 * Unit tests for the Load More helpers behind components/more-stories.tsx
 * (lib/load-more.ts).
 *
 * Run via: `npm run test:unit`
 *
 * Two things are pinned here:
 *  - The button must stay rendered while a page is being fetched. It used to
 *    disappear exactly when the user needed feedback (issue #2654).
 *  - Fetched pages are merged by slug. The prefetch and the click can share one
 *    request, and WordPress cursors can overlap, so a naive concat renders the
 *    same card twice (and duplicate React keys).
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  LOAD_MORE_BATCH_SIZE,
  mergeUniquePosts,
  getLoadMoreState,
} from "../../lib/load-more";

const edge = (slug: string) => ({ node: { slug } });

test("mergeUniquePosts appends new posts in server order", () => {
  const existing = [edge("a"), edge("b")];
  const merged = mergeUniquePosts(existing, [edge("c"), edge("d")]);
  assert.deepEqual(merged.map(({ node }) => node.slug), ["a", "b", "c", "d"]);
});

test("mergeUniquePosts drops posts that are already loaded", () => {
  // A page fetched with an overlapping cursor repeats the tail of the last one.
  const existing = [edge("a"), edge("b"), edge("c")];
  const merged = mergeUniquePosts(existing, [edge("c"), edge("d")]);
  assert.deepEqual(merged.map(({ node }) => node.slug), ["a", "b", "c", "d"]);
});

test("mergeUniquePosts drops duplicates inside one fetched page", () => {
  const merged = mergeUniquePosts([edge("a")], [edge("b"), edge("b"), edge("c")]);
  assert.deepEqual(merged.map(({ node }) => node.slug), ["a", "b", "c"]);
});

test("mergeUniquePosts ignores edges without a slug", () => {
  const merged = mergeUniquePosts([edge("a")], [edge(""), edge("b")]);
  assert.deepEqual(merged.map(({ node }) => node.slug), ["a", "b"]);
});

test("mergeUniquePosts does not mutate its inputs", () => {
  const existing = [edge("a")];
  const incoming = [edge("b")];
  mergeUniquePosts(existing, incoming);
  assert.deepEqual(existing.map(({ node }) => node.slug), ["a"]);
  assert.deepEqual(incoming.map(({ node }) => node.slug), ["b"]);
});

test("mergeUniquePosts handles an empty fetched page", () => {
  const existing = [edge("a")];
  assert.deepEqual(mergeUniquePosts(existing, []), existing);
});

test("Load More stays visible while the next page is being fetched", () => {
  // Nothing buffered locally, the request is in flight: this is the moment the
  // old button vanished (issue #2654).
  const state = getLoadMoreState({
    isSearchMode: false,
    visibleCount: 12,
    filteredCount: 12,
    loadedCount: 12,
    hasMore: true,
    isLoading: true,
    isPrefetching: false,
  });
  assert.equal(state.show, true);
  assert.equal(state.busy, true);
});

test("Load More stays visible while a prefetch is in flight", () => {
  const state = getLoadMoreState({
    isSearchMode: false,
    visibleCount: 12,
    filteredCount: 12,
    loadedCount: 12,
    hasMore: true,
    isLoading: false,
    isPrefetching: true,
  });
  assert.equal(state.show, true);
  assert.equal(state.busy, true);
});

test("Load More is visible when more server pages exist", () => {
  const state = getLoadMoreState({
    isSearchMode: false,
    visibleCount: 12,
    filteredCount: 12,
    loadedCount: 12,
    hasMore: true,
    isLoading: false,
    isPrefetching: false,
  });
  assert.deepEqual(state, { show: true, busy: false });
});

test("Load More is visible when prefetched posts are waiting off-screen", () => {
  const state = getLoadMoreState({
    isSearchMode: false,
    visibleCount: 12,
    filteredCount: 30,
    loadedCount: 30,
    hasMore: false,
    isLoading: false,
    isPrefetching: false,
  });
  assert.equal(state.show, true);
});

test("Load More disappears only when everything is shown and no pages remain", () => {
  const state = getLoadMoreState({
    isSearchMode: false,
    visibleCount: 30,
    filteredCount: 30,
    loadedCount: 30,
    hasMore: false,
    isLoading: false,
    isPrefetching: false,
  });
  assert.deepEqual(state, { show: false, busy: false });
});

test("search mode pages through the filtered list", () => {
  const hiddenMatches = getLoadMoreState({
    isSearchMode: true,
    visibleCount: 12,
    filteredCount: 20,
    loadedCount: 100,
    hasMore: false,
    isLoading: false,
    isPrefetching: false,
  });
  assert.equal(hiddenMatches.show, true);

  const allMatchesShown = getLoadMoreState({
    isSearchMode: true,
    visibleCount: 20,
    filteredCount: 20,
    loadedCount: 100,
    hasMore: false,
    isLoading: false,
    isPrefetching: false,
  });
  assert.equal(allMatchesShown.show, false);
});

test("the batch size matches the nine-post stride the grid was designed around", () => {
  assert.equal(LOAD_MORE_BATCH_SIZE, 9);
});
