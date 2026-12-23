import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/router";
import { Post } from "../types/post";
import { getExcerpt } from "../utils/excerpt";
import PostCard from "./post-card";
import PostGrid from "./post-grid";
import { FaSearch } from 'react-icons/fa';
import { fetchMorePosts, getAllPostsForSearch } from "../lib/api";
import {
  LOAD_MORE_BATCH_SIZE,
  PREFETCH_ROOT_MARGIN,
  getLoadMoreState,
  mergeUniquePosts,
} from "../lib/load-more";

interface MoreStoriesProps {
  posts: { node: Post }[];
  isCommunity: boolean;
  isIndex: boolean;
  isSearchPage?: boolean;
  showSearch?: boolean;
  initialPageInfo?: { hasNextPage: boolean; endCursor: string | null };
  externalSearchTerm?: string;
  onSearchChange?: (term: string) => void;
}

export default function MoreStories({
  posts: initialPosts,
  isCommunity,
  isIndex,
  isSearchPage = false,
  showSearch = false,
  initialPageInfo,
  externalSearchTerm,
  onSearchChange,
}: MoreStoriesProps) {
  
  const router = useRouter();
  
  //Internal state for search if not controlled by parent
  const [localSearchTerm, setLocalSearchTerm] = useState("");
  // Determine which search term to use (Parent's or Local)
  const searchTerm = externalSearchTerm !== undefined ? externalSearchTerm : localSearchTerm;
  
  const [allPosts, setAllPosts] = useState<{ node: Post }[]>([]);
  const [visibleCount, setVisibleCount] = useState(12);
  const [loading, setLoading] = useState(false);
  const [prefetching, setPrefetching] = useState(false);
  // No pageInfo means the caller has no pagination context (e.g. the "More
  // Stories" rail on a post page). Assuming a next page there made Load More
  // re-fetch the first page and duplicate the rail.
  const [hasMore, setHasMore] = useState(initialPageInfo?.hasNextPage ?? false);
  const [error, setError] = useState<string | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [fullPostsCache, setFullPostsCache] = useState<{ node: Post }[]>([]);
  // Callback ref, not useRef: the sentinel only mounts once posts exist, and the
  // observer effect must re-run when it does.
  const [loadMoreSentinel, setLoadMoreSentinel] = useState<HTMLDivElement | null>(null);

  // Async handlers read the refs, not the render-time state they closed over.
  const hasMoreRef = useRef(hasMore);
  const endCursorRef = useRef(initialPageInfo?.endCursor ?? null);
  // Shared by the click and the scroll prefetch so one page is fetched once.
  const nextPageRequestRef = useRef<Promise<any> | null>(null);

  // Initialize posts based on page type
  useEffect(() => {
    if (isSearchPage) {
      setAllPosts(initialPosts); // Search page usually has all posts passed
    } else {
      setAllPosts(initialPosts); // Index pages now also need all posts to filter locally
    }
  }, [initialPosts, isSearchPage]);

  // 1. Sync Input from URL on Load
  useEffect(() => {
    if (!router.isReady || externalSearchTerm !== undefined) return;
    const q = router.query.q as string;
    if (q && !localSearchTerm) {
      setLocalSearchTerm(q);
    }
  }, [router.isReady, router.query, externalSearchTerm]);

  // Fetch all posts when user starts searching on blog reading pages
  useEffect(() => {
    // Only fetch if:
    // 1. We're on a blog reading page (showSearch is true)
    // 2. User has typed something
    // 3. We haven't already cached the full posts
    if (showSearch && searchTerm && !fullPostsCache.length && !searchLoading) {
      setSearchLoading(true);
      getAllPostsForSearch(false)
        .then((fetchedPosts) => {
          setFullPostsCache(fetchedPosts);
          setSearchLoading(false);
        })
        .catch((err) => {
          console.error('Error fetching all posts for search:', err);
          setSearchLoading(false);
        });
    }
  }, [searchTerm, showSearch, fullPostsCache.length, searchLoading]);

  // 2. Handle Search Input (Universal URL Sync + Local State)
  const handleSearchChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const value = event.target.value;
    
    // If Parent controls input (Search Page), let parent handle it
    if (onSearchChange) {
      onSearchChange(value);
    } else {
      // Listing Page Logic (Community or Tech)
      setLocalSearchTerm(value);
      
      // Update URL instantly for ALL pages (Community & Tech)
      if (typeof window !== "undefined") {
        const url = new URL(window.location.href);
        if (value) {
          url.searchParams.set("q", value);
        } else {
          url.searchParams.delete("q");
        }
        // Use replaceState to update URL without reloading
        window.history.replaceState({ path: url.href }, "", url.toString());
      }
    }
  };

  // 3. Handle Enter Key (Conditional Logic)
  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      // ONLY redirect if we are on Community AND NOT already on the search page
      if (isCommunity && !isSearchPage && searchTerm.trim()) {
        event.preventDefault();
        router.push(`/community/search?q=${encodeURIComponent(searchTerm)}`);
      }
      // For Technology (!isCommunity), do nothing. The local filter is already active.
    }
  };

  // 4. Filtering Logic
  // If we're on a blog reading page and user is searching, use the full cache
  // Otherwise, use the initially loaded posts
  const postsToDisplay = (showSearch && searchTerm && fullPostsCache.length > 0) 
    ? fullPostsCache 
    : allPosts;
  
  const normalizedSearchTerm = searchTerm.toLowerCase();
  const filteredPosts = postsToDisplay
    .filter(({ node }) =>
      (node.title || '').toLowerCase().includes(normalizedSearchTerm) ||
      (node.excerpt || '').toLowerCase().includes(normalizedSearchTerm)
    );

  // Reset visible count when search changes
  useEffect(() => {
    // If searching, show standard amount. If search cleared, revert.
    setVisibleCount(12);
    setError(null);
  }, [searchTerm]);

  // Fetch the next server page once and share the request between the scroll
  // prefetch and the button, so the two can never append the same page twice.
  const fetchNextPage = useCallback(async () => {
    if (nextPageRequestRef.current) return nextPageRequestRef.current;
    if (!hasMoreRef.current) return null;

    const category = isCommunity ? 'community' : 'technology';
    const request = fetchMorePosts(category, endCursorRef.current)
      .then((result) => {
        if (result.edges.length > 0) {
          setAllPosts((current) => mergeUniquePosts(current, result.edges));
          setHasMore(result.pageInfo.hasNextPage);
          endCursorRef.current = result.pageInfo.endCursor;
          hasMoreRef.current = result.pageInfo.hasNextPage;
        } else {
          setHasMore(false);
          hasMoreRef.current = false;
        }
        return result;
      })
      .finally(() => {
        if (nextPageRequestRef.current === request) {
          nextPageRequestRef.current = null;
        }
      });

    nextPageRequestRef.current = request;
    return request;
  }, [isCommunity]);

  const prefetchNextPage = useCallback(async () => {
    if (isSearchPage || searchTerm || !hasMoreRef.current) return;
    if (nextPageRequestRef.current) return;

    setPrefetching(true);
    try {
      await fetchNextPage();
    } catch (err) {
      // Background failures stay quiet: the button remains, and clicking it
      // retries and surfaces the error.
      console.error('Error prefetching more posts:', err);
    } finally {
      setPrefetching(false);
    }
  }, [fetchNextPage, isSearchPage, searchTerm]);

  // Prefetch before the user reaches the bottom, so the next page is usually
  // already local by the time they click.
  useEffect(() => {
    if (!loadMoreSentinel || isSearchPage || searchTerm || !hasMore) return;
    if (typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void prefetchNextPage();
        }
      },
      { rootMargin: PREFETCH_ROOT_MARGIN }
    );

    observer.observe(loadMoreSentinel);
    return () => observer.disconnect();
  }, [loadMoreSentinel, hasMore, isSearchPage, searchTerm, prefetchNextPage]);

  const loadMorePosts = async () => {
    if (loading) return;

    // If we are searching, we just show more from the filtered list (pagination)
    if (searchTerm || isSearchPage) {
      setVisibleCount(prev => prev + LOAD_MORE_BATCH_SIZE);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      // Nothing prefetched and nothing left on screen: wait for the shared
      // request (which the prefetch may already have started).
      if (visibleCount >= allPosts.length && hasMoreRef.current) {
        await fetchNextPage();
      }
      setVisibleCount(prev => prev + LOAD_MORE_BATCH_SIZE);
    } catch (error) {
      console.error('Error loading more posts:', error);
      setError('Failed to load more posts. Please try again later.');
    } finally {
      setLoading(false);
    }
  };

  const { show: showLoadMore, busy: loadMoreBusy } = getLoadMoreState({
    isSearchMode: isSearchPage || Boolean(searchTerm),
    visibleCount,
    filteredCount: filteredPosts.length,
    loadedCount: allPosts.length,
    hasMore,
    isLoading: loading,
    isPrefetching: prefetching,
  });

  return (
    <section>
      <h2 className="bg-gradient-to-r from-orange-200 to-orange-100 bg-[length:100%_20px] bg-no-repeat bg-left-bottom w-max mb-8 text-4xl heading1 md:text-4xl font-bold tracking-tighter leading-tight">
        {isSearchPage ? (
            searchTerm ? `Results for "${searchTerm}"` : "Search Results"
        ) : (
            "More Stories"
        )}
      </h2>
      
      {(isIndex || isSearchPage || showSearch) && (
        <div className="flex w-full mb-8">
          <div className="relative w-full">
            <input
              type="text"
              placeholder={`Search ${isCommunity ? 'Community' : 'Technology'} posts...`}
              value={searchTerm}
              onChange={handleSearchChange}
              onKeyDown={handleKeyDown}
              className="w-full p-4 pl-10 rounded-full border border-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            />
            {searchLoading ? (
              <div className="absolute left-3 top-1/2 transform -translate-y-1/2">
                <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-orange-500" />
              </div>
            ) : (
              <FaSearch className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-500" />
            )}
          </div>
        </div>
      )}

      {filteredPosts.length === 0 ? (
        <p className="text-center text-gray-500">No posts found matching {`"${searchTerm}"`}</p>
      ) : (
        <>
          <PostGrid>
            {filteredPosts.slice(0, visibleCount).map(({ node }) => (
              <PostCard
                key={node.slug}
                title={node.title}
                coverImage={node.featuredImage}
                date={node.date}
                author={node.ppmaAuthorName}
                slug={node.slug}
                excerpt={getExcerpt(node.excerpt, 20)}
                isCommunity={
                  node.categories?.edges?.[0]?.node?.name === "technology" ? false : true
                }
              />
            ))}
          </PostGrid>

          <div ref={setLoadMoreSentinel} className="flex flex-col items-center gap-4 mb-8">
            {error && (
              <div className="text-red-500 text-center p-4 bg-red-50 rounded-lg w-full max-w-md">
                {error}
              </div>
            )}

            {showLoadMore && (
              <button
                type="button"
                onClick={loadMorePosts}
                disabled={loadMoreBusy}
                aria-busy={loadMoreBusy}
                data-testid="load-more"
                className="px-6 py-2 bg-orange-500 text-white rounded-full hover:bg-orange-600 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center min-w-[150px]"
              >
                {loadMoreBusy ? (
                  <>
                    <span
                      className="animate-spin rounded-full h-5 w-5 border-b-2 border-white mr-2"
                      aria-hidden="true"
                    />
                    <span>Loading…</span>
                  </>
                ) : (
                  'Load More Posts'
                )}
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
