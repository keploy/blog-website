// Builds https://keploy.io/blog/llms.txt and /blog/llms-articles.txt from the
// posts in WordPress, on request (pages/api/llms-txt.ts), cached at the edge
// and in memory per function instance (getLlmsIndex).
//
// Post content lives in WordPress, not in this repository, so these files are
// never committed: a committed copy goes stale the moment a post is published
// and would fail every unrelated pull request until someone regenerated it.
//
//   llms.txt           the hand-written preface (lib/llms-preface.ts), the
//                      newest articles of each category, and a link to:
//   llms-articles.txt  every published article, grouped by category, newest
//                      first, at its final URL (after the site's redirects).
//
// public/llms-full.txt stays hand-written; scripts/check-llms-txt.ts checks
// its post links against WordPress on a schedule.

import { blogRedirects } from "../config/blog-redirects";
import vercelConfig from "../vercel.json";
import { LLMS_PREFACE } from "./llms-preface";

export const SITE_URL = "https://keploy.io";
export const BASE_PATH = "/blog";
export const LLMS_TXT_URL = `${SITE_URL}${BASE_PATH}/llms.txt`;
export const LLMS_ARTICLES_URL = `${SITE_URL}${BASE_PATH}/llms-articles.txt`;
/** Articles per category listed in llms.txt itself; the rest are in llms-articles.txt. */
export const LATEST_PER_CATEGORY = 25;

/**
 * The WPGraphQL endpoint, for the route and scripts/check-llms-txt.ts alike.
 * next.config.js requires WORDPRESS_API_URL; the public endpoint is only a
 * fallback for running the script locally.
 */
export const WORDPRESS_API_URL =
  process.env.WORDPRESS_API_URL ||
  process.env.NEXT_PUBLIC_WORDPRESS_API_URL ||
  "https://wp.keploy.io/graphql";

const PAGE_SIZE = 100;
/** WordPress has about 600 posts; 50 pages of 100 is a loop, not a blog. */
const MAX_PAGES = 50;
/** One request's limit, cut further to what is left of the deadline. */
export const DEFAULT_ATTEMPT_TIMEOUT_MS = 10000;
const FETCH_ATTEMPTS = 3;
/**
 * Total time for one build. Pages follow a cursor, so they are sequential
 * (about 6 pages at 2s each today, 12-14s in all); no page or retry starts
 * after this, and each request is cut off at what is left. keploy.io/blog sits
 * behind CloudFront, whose default origin timeout is 30s, so the route has to
 * answer (in full or with its fallback) well before that: if WordPress hangs,
 * 10s + 1s wait + 10s + 2s wait + the 2s left ends the build at 25s.
 * Scripts with no CDN in front pass a longer deadlineMs.
 */
export const DEFAULT_DEADLINE_MS = 25000;
/** How long one built index is reused in memory, per function instance. */
export const INDEX_TTL_MS = 10 * 60 * 1000;
/**
 * After a failed build, how long requests get that failure (and the route's
 * fallback) at once instead of each waiting up to the deadline again.
 */
export const RETRY_AFTER_FAILURE_MS = 60 * 1000;
/** The heading that only a full llms.txt has; the preface-only fallback lacks it. */
export const LATEST_ARTICLES_HEADING = "## Latest Articles";
const MAX_DESCRIPTION = 200;

export const CATEGORIES = [
  { slug: "technology", label: "Technology" },
  { slug: "community", label: "Community" },
] as const;
type CategorySlug = (typeof CATEGORIES)[number]["slug"];
const CATEGORY_SLUGS = new Set<string>(CATEGORIES.map((c) => c.slug));

export type WpPost = {
  title?: string | null;
  slug?: string | null;
  date?: string | null;
  excerpt?: string | null;
  seo?: { metaDesc?: string | null } | null;
  categories?: { nodes?: ({ slug?: string | null } | null)[] | null } | null;
};

export type Article = {
  url: string;
  title: string;
  description: string;
  date: string;
};

export const POSTS_QUERY = `
  query LlmsTxtPosts($after: String) {
    posts(
      first: ${PAGE_SIZE}
      after: $after
      where: { status: PUBLISH, orderby: { field: DATE, order: DESC } }
    ) {
      nodes {
        title
        slug
        date
        seo { metaDesc }
        categories { nodes { slug } }
      }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

// `excerpt` is only the fallback for a post with no SEO description (none
// today), and asking for it on every post costs WordPress about 4s a build,
// so it is fetched for just those posts (fillMissingExcerpts).
export const EXCERPTS_QUERY = `
  query LlmsTxtExcerpts($names: [String]) {
    posts(first: ${PAGE_SIZE}, where: { status: PUBLISH, nameIn: $names }) {
      nodes { slug excerpt }
    }
  }
`;

/** An error worth another attempt: the network, a timeout, 429 or a 5xx. */
class RetryableError extends Error {}

type PostsPage = {
  nodes?: (WpPost | null)[] | null;
  pageInfo?: { hasNextPage?: boolean | null; endCursor?: string | null } | null;
};

export type FetchOptions = {
  fetchImpl?: typeof fetch;
  retryDelayMs?: number;
  /** Total time budget in ms (default DEFAULT_DEADLINE_MS). */
  deadlineMs?: number;
  /** One request's limit in ms (default DEFAULT_ATTEMPT_TIMEOUT_MS). */
  attemptTimeoutMs?: number;
};

type Budget = {
  fetchImpl: typeof fetch;
  retryDelayMs: number;
  attemptTimeoutMs: number;
  deadlineMs: number;
  deadlineAt: number;
};

function budgetFrom({
  fetchImpl = fetch,
  retryDelayMs = 1000,
  deadlineMs = DEFAULT_DEADLINE_MS,
  attemptTimeoutMs = DEFAULT_ATTEMPT_TIMEOUT_MS,
}: FetchOptions): Budget {
  return { fetchImpl, retryDelayMs, attemptTimeoutMs, deadlineMs, deadlineAt: Date.now() + deadlineMs };
}

function deadlineError(budget: Budget, lastError?: unknown): Error {
  const last = lastError instanceof Error ? ` (last error: ${lastError.message})` : "";
  return new Error(`WPGraphQL did not finish within the ${budget.deadlineMs}ms deadline${last}`);
}

/** One GraphQL request with retries, inside the build's deadline. */
async function queryWordPress(
  endpoint: string,
  query: string,
  variables: Record<string, unknown>,
  budget: Budget,
): Promise<any> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= FETCH_ATTEMPTS; attempt++) {
    const remaining = budget.deadlineAt - Date.now();
    if (remaining <= 0) throw deadlineError(budget, lastError);
    const timeoutMs = Math.min(budget.attemptTimeoutMs, remaining);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      let res: Response;
      try {
        res = await budget.fetchImpl(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query, variables }),
          signal: controller.signal,
        });
      } catch (error: any) {
        throw new RetryableError(
          error?.name === "AbortError"
            ? `WPGraphQL timed out after ${timeoutMs}ms`
            : `WPGraphQL request failed: ${error?.message ?? error}`,
        );
      }
      if (res.status === 429 || res.status >= 500) {
        throw new RetryableError(`WPGraphQL returned HTTP ${res.status}`);
      }
      if (!res.ok) throw new Error(`WPGraphQL returned HTTP ${res.status}`);
      let json: any;
      try {
        json = await res.json();
      } catch (error: any) {
        // A connection dropped mid-body (or a cut-off body) is worth a retry.
        throw new RetryableError(
          error?.name === "AbortError"
            ? `WPGraphQL timed out after ${timeoutMs}ms`
            : `WPGraphQL response could not be read: ${error?.message ?? error}`,
        );
      }
      if (json.errors?.length) {
        throw new Error(
          `WPGraphQL errors: ${json.errors.map((e: any) => e.message).join("; ")}`,
        );
      }
      if (!json.data?.posts) throw new Error("WPGraphQL returned no posts field");
      return json.data;
    } catch (error) {
      if (!(error instanceof RetryableError)) throw error;
      lastError = error;
      if (attempt < FETCH_ATTEMPTS) {
        const delay = budget.retryDelayMs * attempt;
        // A retry that could not start before the deadline is no retry.
        if (Date.now() + delay >= budget.deadlineAt) throw deadlineError(budget, lastError);
        await new Promise((r) => setTimeout(r, delay));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError;
}

async function fetchAllPostsWithin(endpoint: string, budget: Budget): Promise<WpPost[]> {
  const posts: WpPost[] = [];
  const cursors = new Set<string>();
  let after: string | null = null;
  for (let page = 1; ; page++) {
    if (page > MAX_PAGES) {
      throw new Error(`WPGraphQL sent more than ${MAX_PAGES} pages of posts`);
    }
    const result: PostsPage = (await queryWordPress(endpoint, POSTS_QUERY, { after }, budget)).posts;
    posts.push(...(result.nodes ?? []).filter((p): p is WpPost => Boolean(p)));
    if (!result.pageInfo?.hasNextPage) break;
    const next = result.pageInfo.endCursor;
    if (!next) throw new Error("WPGraphQL said another page exists but sent no endCursor");
    if (cursors.has(next)) throw new Error(`WPGraphQL repeated the cursor ${next}`);
    cursors.add(next);
    after = next;
  }
  if (posts.length === 0) throw new Error("WPGraphQL returned 0 posts");
  return posts;
}

/**
 * Every published post, following WPGraphQL's cursor to the last page, within
 * a total deadline. Posts come without `excerpt`: see fillMissingExcerpts.
 */
export function fetchAllPosts(endpoint: string, options: FetchOptions = {}): Promise<WpPost[]> {
  return fetchAllPostsWithin(endpoint, budgetFrom(options));
}

async function fillMissingExcerptsWithin(
  posts: WpPost[],
  endpoint: string,
  budget: Budget,
): Promise<WpPost[]> {
  const missing = posts.filter((p) => p.slug && !clean(p.seo?.metaDesc));
  for (let i = 0; i < missing.length; i += PAGE_SIZE) {
    const batch = missing.slice(i, i + PAGE_SIZE);
    const data = await queryWordPress(
      endpoint,
      EXCERPTS_QUERY,
      { names: batch.map((p) => p.slug) },
      budget,
    );
    const bySlug = new Map<string, string>();
    for (const n of data.posts.nodes ?? []) {
      if (n?.slug) bySlug.set(n.slug, n.excerpt ?? "");
    }
    for (const p of batch) p.excerpt = bySlug.get(p.slug!) ?? p.excerpt;
  }
  return posts;
}

/** Adds `excerpt` to the posts that have no SEO description (the fallback). */
export function fillMissingExcerpts(
  posts: WpPost[],
  endpoint: string,
  options: FetchOptions = {},
): Promise<WpPost[]> {
  return fillMissingExcerptsWithin(posts, endpoint, budgetFrom(options));
}

// ---- Redirects ----------------------------------------------------------
// The same literal redirects the sitemap folds in (scripts/generate-sitemap.mjs
// loadRedirectMap): vercel.json (sources include /blog) and next.config.js
// (config/blog-redirects.js, sources relative to /blog). Conditional,
// parameterised and off-site rules are skipped.

type RedirectRule = {
  source?: string;
  destination?: string;
  has?: unknown;
  missing?: unknown;
  basePath?: boolean;
};

export function normalizePath(value: string): string {
  if (!value) return "";
  let out = value.split("#")[0].split("?")[0];
  if (!out.startsWith("/")) out = `/${out}`;
  if (out.length > 1 && out.endsWith("/")) out = out.slice(0, -1);
  return out;
}

export function buildRedirectMap(
  vercelRules: RedirectRule[] = (vercelConfig as { redirects?: RedirectRule[] }).redirects ?? [],
  nextRules: RedirectRule[] = blogRedirects,
): Map<string, string> {
  const map = new Map<string, string>();
  const add = (r: RedirectRule, prefix: string) => {
    if (typeof r?.source !== "string" || typeof r.destination !== "string") return;
    if (r.has || r.missing) return;
    if (/^https?:\/\//i.test(r.destination)) return;
    if (/[()*:?[\]+|]/.test(r.source)) return;
    const usePrefix = r.basePath === false ? "" : prefix;
    const from = normalizePath(`${usePrefix}${r.source}`);
    const to = normalizePath(`${usePrefix}${r.destination}`);
    if (from && to && from !== to) map.set(from, to);
  };
  for (const r of vercelRules) add(r, "");
  for (const r of nextRules) add(r, BASE_PATH);
  return map;
}

/** The final path of `p` after following redirects (hop cap, cycle guard). */
export function resolvePath(p: string, redirectMap: Map<string, string>): string {
  let out = normalizePath(p);
  const seen = new Set<string>();
  while (redirectMap.has(out) && seen.size < 10 && !seen.has(out)) {
    seen.add(out);
    out = redirectMap.get(out)!;
  }
  return out;
}

// ---- Text ---------------------------------------------------------------

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  hellip: "…",
  ndash: "-",
  mdash: "-",
  rsquo: "'",
  lsquo: "'",
  rdquo: '"',
  ldquo: '"',
};

function decodeEntities(s: string): string {
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, code: string) => {
    if (code[0] === "#") {
      const n =
        code[1] === "x" || code[1] === "X"
          ? parseInt(code.slice(2), 16)
          : parseInt(code.slice(1), 10);
      // String.fromCodePoint throws above 0x10FFFF; lone surrogates are not text.
      return n >= 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff)
        ? String.fromCodePoint(n)
        : m;
    }
    return ENTITIES[code.toLowerCase()] ?? m;
  });
}

/** One line of plain text: no tags, entities, "[…]" or line breaks. */
function clean(s: unknown): string {
  return decodeEntities(String(s ?? "").replace(/<[^>]*>/g, " "))
    .replace(/\[…\]|\[\.\.\.\]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Markdown link text: brackets escaped so they cannot end the link early. */
function linkText(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/([[\]])/g, "\\$1");
}

function truncate(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, "")}…`;
}

function describe(post: WpPost): string {
  const meta = clean(post.seo?.metaDesc);
  const text = meta || clean(post.excerpt).replace(/^Table of Contents\s*/i, "");
  return truncate(text, MAX_DESCRIPTION);
}

// ---- Index --------------------------------------------------------------

/**
 * Every published post at its final URL, bucketed by the category that URL
 * lives under, newest first. When redirects fold two posts into one URL, the
 * post that lives at that URL itself wins (its title is the page's title);
 * otherwise the newest.
 */
export function buildIndex(
  posts: WpPost[],
  redirectMap: Map<string, string> = buildRedirectMap(),
): Map<CategorySlug, Article[]> {
  const byUrl = new Map<string, { article: Article; ownUrl: boolean }>();
  for (const post of posts) {
    const filedUnder = (post.categories?.nodes ?? [])
      .map((n) => n?.slug)
      .find((slug): slug is string => !!slug && CATEGORY_SLUGS.has(slug));
    if (!filedUnder || !post.slug) continue;
    const own = normalizePath(`${BASE_PATH}/${filedUnder}/${post.slug}`);
    const finalPath = resolvePath(own, redirectMap);
    const url = `${SITE_URL}${finalPath}`;
    const ownUrl = finalPath === own;
    const existing = byUrl.get(url);
    if (existing && (existing.ownUrl || !ownUrl)) continue;
    byUrl.set(url, {
      ownUrl,
      article: {
        url,
        title: clean(post.title) || post.slug,
        description: describe(post),
        date: String(post.date ?? ""),
      },
    });
  }
  const byCategory = new Map<CategorySlug, Article[]>(CATEGORIES.map((c) => [c.slug, []]));
  for (const { article } of Array.from(byUrl.values())) {
    const m = article.url.match(/^https:\/\/keploy\.io\/blog\/([^/]+)\//);
    const category = (m && CATEGORY_SLUGS.has(m[1]) ? m[1] : null) as CategorySlug | null;
    if (category) byCategory.get(category)!.push(article);
  }
  for (const list of Array.from(byCategory.values())) {
    // Newest first; the URL breaks ties so the order is stable.
    list.sort((a, b) => b.date.localeCompare(a.date) || a.url.localeCompare(b.url));
  }
  return byCategory;
}

export type LlmsIndex = Map<CategorySlug, Article[]>;

/** Every published post from WordPress, as an index, inside one deadline. */
export async function loadLlmsIndex(
  endpoint: string = WORDPRESS_API_URL,
  options: FetchOptions = {},
): Promise<LlmsIndex> {
  const budget = budgetFrom(options);
  const posts = await fetchAllPostsWithin(endpoint, budget);
  await fillMissingExcerptsWithin(posts, endpoint, budget);
  return buildIndex(posts);
}

// One index per function instance, reused for INDEX_TTL_MS. Concurrent
// requests (llms.txt and llms-articles.txt included) share one in-flight
// WordPress fetch. A failure is not cached as an index: for
// RETRY_AFTER_FAILURE_MS the same error comes back at once (so the route can
// fall back without waiting), then the next request tries WordPress again.
// The last index that built is kept apart and never cleared by a failure, so
// the route can still serve it while WordPress is down (getLastGoodLlmsIndex).
let cachedIndex: { promise: Promise<LlmsIndex>; at: number } | null = null;
let lastFailure: { error: unknown; at: number } | null = null;
let lastGoodIndex: LlmsIndex | null = null;

export function getLlmsIndex({
  endpoint = WORDPRESS_API_URL,
  ttlMs = INDEX_TTL_MS,
  retryAfterMs = RETRY_AFTER_FAILURE_MS,
  ...options
}: FetchOptions & { endpoint?: string; ttlMs?: number; retryAfterMs?: number } = {}): Promise<LlmsIndex> {
  if (cachedIndex && Date.now() - cachedIndex.at < ttlMs) return cachedIndex.promise;
  if (!cachedIndex && lastFailure && Date.now() - lastFailure.at < retryAfterMs) {
    return Promise.reject(lastFailure.error);
  }
  const entry = { at: Date.now(), promise: null as unknown as Promise<LlmsIndex> };
  entry.promise = loadLlmsIndex(endpoint, options).then(
    (index) => {
      entry.at = Date.now(); // fresh from when WordPress answered
      lastGoodIndex = index;
      lastFailure = null;
      return index;
    },
    (error) => {
      if (cachedIndex === entry) cachedIndex = null;
      lastFailure = { error, at: Date.now() };
      throw error;
    },
  );
  cachedIndex = entry;
  return entry.promise;
}

/** The last index this instance built, however old; null if none has. */
export function getLastGoodLlmsIndex(): LlmsIndex | null {
  return lastGoodIndex;
}

/** For tests: forget the cached index, the last failure and the last good index. */
export function clearLlmsIndexCache(): void {
  cachedIndex = null;
  lastFailure = null;
  lastGoodIndex = null;
}

const articleLine = (a: Article) =>
  `- [${linkText(a.title)}](${a.url})${a.description ? `: ${a.description}` : ""}`;

const total = (byCategory: Map<CategorySlug, Article[]>) =>
  Array.from(byCategory.values()).reduce((n, l) => n + l.length, 0);

/** /blog/llms.txt: the preface, the newest articles, and where the rest are. */
export function formatLlmsTxt(byCategory: LlmsIndex): string {
  const out = [
    LLMS_PREFACE.trim(),
    "",
    LATEST_ARTICLES_HEADING,
    "",
    `The newest ${LATEST_PER_CATEGORY} articles of each category. All ${total(byCategory)} published articles, with descriptions: ${LLMS_ARTICLES_URL}`,
  ];
  for (const { slug, label } of CATEGORIES) {
    const list = byCategory.get(slug)!;
    out.push("", `### ${label}`, "");
    out.push(...list.slice(0, LATEST_PER_CATEGORY).map(articleLine));
  }
  out.push(
    "",
    "## Optional",
    "",
    `- [Every article](${LLMS_ARTICLES_URL}): all ${total(byCategory)} published articles, grouped by category, newest first`,
  );
  return out.join("\n") + "\n";
}

/**
 * /blog/llms.txt when WordPress fails and this instance has no index yet:
 * the hand-written preface alone, which needs nothing from WordPress.
 */
export function formatPrefaceOnlyLlmsTxt(): string {
  return LLMS_PREFACE.trim() + "\n";
}

/** /blog/llms-articles.txt: every published article. */
export function formatArticlesTxt(byCategory: LlmsIndex): string {
  const out = [
    "# Keploy Blog: every article",
    "",
    `> All ${total(byCategory)} published articles on https://keploy.io/blog, grouped by category, newest first, each at its final URL. Built from WordPress on request. Site overview: ${LLMS_TXT_URL}`,
  ];
  for (const { slug, label } of CATEGORIES) {
    const list = byCategory.get(slug)!;
    out.push("", `## ${label} (${list.length})`, "");
    out.push(...list.map(articleLine));
  }
  return out.join("\n") + "\n";
}

/** Post links in `text` that are not a published post at that exact URL. */
export function findStalePostLinks(
  text: string,
  byCategory: Map<CategorySlug, Article[]>,
  redirectMap: Map<string, string> = buildRedirectMap(),
): string[] {
  const postUrls = new Set(Array.from(byCategory.values()).flat().map((a) => a.url));
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const m of Array.from(text.matchAll(/https:\/\/keploy\.io\/blog\/[^\s)<>"'`\]*]+/g))) {
    const url = m[0].replace(/[.,;:]+$/, "");
    if (seen.has(url)) continue;
    seen.add(url);
    const p = normalizePath(url.slice(SITE_URL.length));
    const parts = p.split("/").filter(Boolean); // ["blog", category, slug]
    if (parts.length !== 3 || !CATEGORY_SLUGS.has(parts[1])) continue;
    const exact = `${SITE_URL}${p}`;
    if (postUrls.has(exact)) continue;
    const final = `${SITE_URL}${resolvePath(p, redirectMap)}`;
    problems.push(
      final !== exact && postUrls.has(final)
        ? `${url} redirects; link ${final} instead`
        : `${url} is not a published post`,
    );
  }
  return problems;
}
