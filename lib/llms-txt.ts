// Builds https://keploy.io/blog/llms.txt and /blog/llms-articles.txt from the
// posts in WordPress, on request (pages/api/llms-txt.ts, cached at the edge).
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

const PAGE_SIZE = 100;
/** WordPress has about 600 posts; 50 pages of 100 is a loop, not a blog. */
const MAX_PAGES = 50;
const FETCH_TIMEOUT_MS = 15000;
const FETCH_ATTEMPTS = 3;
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
        excerpt
        seo { metaDesc }
        categories { nodes { slug } }
      }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

/** An error worth another attempt: the network, a timeout, 429 or a 5xx. */
class RetryableError extends Error {}

type PostsPage = {
  nodes?: (WpPost | null)[] | null;
  pageInfo?: { hasNextPage?: boolean | null; endCursor?: string | null } | null;
};

async function fetchPostsPage(
  endpoint: string,
  after: string | null,
  fetchImpl: typeof fetch,
  retryDelayMs: number,
): Promise<PostsPage> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= FETCH_ATTEMPTS; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      let res: Response;
      try {
        res = await fetchImpl(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query: POSTS_QUERY, variables: { after } }),
          signal: controller.signal,
        });
      } catch (error: any) {
        throw new RetryableError(
          error?.name === "AbortError"
            ? `WPGraphQL timed out after ${FETCH_TIMEOUT_MS}ms`
            : `WPGraphQL request failed: ${error?.message ?? error}`,
        );
      }
      if (res.status === 429 || res.status >= 500) {
        throw new RetryableError(`WPGraphQL returned HTTP ${res.status}`);
      }
      if (!res.ok) throw new Error(`WPGraphQL returned HTTP ${res.status}`);
      const json: any = await res.json();
      if (json.errors?.length) {
        throw new Error(
          `WPGraphQL errors: ${json.errors.map((e: any) => e.message).join("; ")}`,
        );
      }
      if (!json.data?.posts) throw new Error("WPGraphQL returned no posts field");
      return json.data.posts;
    } catch (error) {
      if (!(error instanceof RetryableError)) throw error;
      lastError = error;
      if (attempt < FETCH_ATTEMPTS) {
        await new Promise((r) => setTimeout(r, retryDelayMs * attempt));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError;
}

/** Every published post, following WPGraphQL's cursor to the last page. */
export async function fetchAllPosts(
  endpoint: string,
  { fetchImpl = fetch, retryDelayMs = 1000 }: { fetchImpl?: typeof fetch; retryDelayMs?: number } = {},
): Promise<WpPost[]> {
  const posts: WpPost[] = [];
  const cursors = new Set<string>();
  let after: string | null = null;
  for (let page = 1; ; page++) {
    if (page > MAX_PAGES) {
      throw new Error(`WPGraphQL sent more than ${MAX_PAGES} pages of posts`);
    }
    const result = await fetchPostsPage(endpoint, after, fetchImpl, retryDelayMs);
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
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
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

const articleLine = (a: Article) =>
  `- [${linkText(a.title)}](${a.url})${a.description ? `: ${a.description}` : ""}`;

const total = (byCategory: Map<CategorySlug, Article[]>) =>
  Array.from(byCategory.values()).reduce((n, l) => n + l.length, 0);

/** /blog/llms.txt: the preface, the newest articles, and where the rest are. */
export function formatLlmsTxt(byCategory: Map<CategorySlug, Article[]>): string {
  const out = [
    LLMS_PREFACE.trim(),
    "",
    "## Latest Articles",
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

/** /blog/llms-articles.txt: every published article. */
export function formatArticlesTxt(byCategory: Map<CategorySlug, Article[]>): string {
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
