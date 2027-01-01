/**
 * Pure helpers behind the "Load More" control in components/more-stories.tsx.
 *
 * Kept out of the component so the two behaviours that regressed in issue
 * #2654 can be tested with the repo's node:test setup: the button must stay
 * rendered while a page is in flight, and fetched pages must merge without
 * duplicating cards.
 */

/** Posts revealed per "Load More" click (a 3-column grid row, three times). */
export const LOAD_MORE_BATCH_SIZE = 9;

/** Start prefetching when the button is this close to entering the viewport. */
export const PREFETCH_ROOT_MARGIN = "600px 0px";

interface PostEdgeLike {
  node: { slug?: string };
}

/**
 * Append a fetched page to the posts already on screen, keyed by slug.
 *
 * WordPress cursors can overlap between pages, and a prefetch and a click can
 * resolve the same request, so a plain concat would render duplicate cards
 * (and duplicate React keys).
 */
export function mergeUniquePosts<T extends PostEdgeLike>(
  existing: T[],
  incoming: T[]
): T[] {
  const seen = new Set(existing.map(({ node }) => node.slug));
  const merged = [...existing];

  for (const edge of incoming) {
    const slug = edge?.node?.slug;
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    merged.push(edge);
  }

  return merged;
}

export interface LoadMoreStateArgs {
  /** Searching/paging through an already-loaded list instead of the feed. */
  isSearchMode: boolean;
  /** How many cards the grid currently shows. */
  visibleCount: number;
  /** How many posts match the active search. */
  filteredCount: number;
  /** How many posts are loaded locally (visible or prefetched). */
  loadedCount: number;
  /** Whether the server has another page. */
  hasMore: boolean;
  /** A click-triggered fetch is in flight. */
  isLoading: boolean;
  /** A scroll-triggered prefetch is in flight. */
  isPrefetching: boolean;
}

export interface LoadMoreState {
  /** Render the button at all. */
  show: boolean;
  /** Show the spinner and disable the button. */
  busy: boolean;
}

/**
 * The button is shown whenever there is something left to reveal, and always
 * while a fetch is in flight. It is hidden only once everything is on screen
 * and the server has no further pages.
 */
export function getLoadMoreState({
  isSearchMode,
  visibleCount,
  filteredCount,
  loadedCount,
  hasMore,
  isLoading,
  isPrefetching,
}: LoadMoreStateArgs): LoadMoreState {
  const canRevealMore = isSearchMode
    ? visibleCount < filteredCount
    : visibleCount < loadedCount || hasMore;

  const busy = isLoading || isPrefetching;
  return { show: canRevealMore || busy, busy };
}
