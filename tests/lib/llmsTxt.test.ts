/**
 * Unit tests for /blog/llms.txt and /blog/llms-articles.txt (lib/llms-txt.ts,
 * served by pages/api/llms-txt.ts).
 *
 * Run via: `npm run test:unit` (part of the required "E2E Tests (chromium)"
 * check). No network: WordPress is a fake fetch.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import {
  DEFAULT_ATTEMPT_TIMEOUT_MS,
  DEFAULT_DEADLINE_MS,
  LATEST_PER_CATEGORY,
  LLMS_ARTICLES_URL,
  buildIndex,
  buildRedirectMap,
  clearLlmsIndexCache,
  fetchAllPosts,
  fillMissingExcerpts,
  getLlmsIndex,
  findStalePostLinks,
  formatArticlesTxt,
  formatLlmsTxt,
  getLastGoodLlmsIndex,
  type WpPost,
} from "../../lib/llms-txt";
import { LLMS_PREFACE } from "../../lib/llms-preface";
import { createLlmsTxtHandler } from "../../pages/api/llms-txt";

const post = (slug: string, category: string, date: string, title = slug, extra: Partial<WpPost> = {}): WpPost => ({
  slug,
  title,
  date,
  excerpt: `<p>About ${slug} [&hellip;]</p>`,
  seo: { metaDesc: "" },
  categories: { nodes: [{ slug: category }] },
  ...extra,
});

const noRedirects = new Map<string, string>();

test("lists each post at its final URL, newest first, with a stable tie-break", () => {
  const index = buildIndex(
    [
      post("b-post", "technology", "2026-01-01T00:00:00"),
      post("a-post", "technology", "2026-01-01T00:00:00"),
      post("new-post", "technology", "2026-02-01T00:00:00"),
      post("comm", "community", "2026-01-05T00:00:00"),
      post("uncategorised", "news", "2026-01-05T00:00:00"),
    ],
    noRedirects,
  );
  assert.deepEqual(
    index.get("technology")!.map((a) => a.url),
    [
      "https://keploy.io/blog/technology/new-post",
      "https://keploy.io/blog/technology/a-post",
      "https://keploy.io/blog/technology/b-post",
    ],
  );
  assert.equal(index.get("community")!.length, 1);
});

test("files a post under the category its redirected URL lives in", () => {
  const map = buildRedirectMap([], [{ source: "/community/moved", destination: "/technology/moved" }]);
  const index = buildIndex([post("moved", "community", "2026-01-01")], map);
  assert.equal(index.get("community")!.length, 0);
  assert.equal(index.get("technology")![0].url, "https://keploy.io/blog/technology/moved");
});

test("when redirects fold two posts into one URL, the post living there keeps its title", () => {
  const map = buildRedirectMap(
    [{ source: "/blog/community/canary-deployment", destination: "/blog/community/deployment-strategies" }],
    [],
  );
  // The redirected-away post is newer, so it is seen first.
  const index = buildIndex(
    [
      post("canary-deployment", "community", "2026-03-01", "Canary Deployment"),
      post("deployment-strategies", "community", "2025-01-01", "Deployment Strategies"),
    ],
    map,
  );
  const list = index.get("community")!;
  assert.equal(list.length, 1);
  assert.equal(list[0].title, "Deployment Strategies");
});

test("builds the same redirect map as the sitemap generator", async () => {
  // scripts/generate-sitemap.mjs loadRedirectMap is the other copy of these
  // rules; importing it (and next.config.js) needs WORDPRESS_API_URL.
  process.env.WORDPRESS_API_URL ||= "https://wp.keploy.io/graphql";
  const { loadRedirectMap } = await import("../../scripts/generate-sitemap.mjs");
  const sitemapMap: Map<string, string> = await loadRedirectMap();
  const ours = buildRedirectMap();
  assert.ok(ours.size > 0);
  assert.deepEqual(Array.from(ours.entries()), Array.from(sitemapMap.entries()));
});

test("skips conditional, parameterised and off-site redirects", () => {
  const map = buildRedirectMap(
    [
      { source: "/blog/a", destination: "/blog/b", has: [{ type: "host" }] },
      { source: "/blog/:slug", destination: "/blog/x" },
      { source: "/blog/c", destination: "https://example.com" },
    ],
    [{ source: "/d", destination: "/e" }],
  );
  assert.deepEqual(Array.from(map.entries()), [["/blog/d", "/blog/e"]]);
});

test("escapes brackets in titles and cleans descriptions to one line", () => {
  const index = buildIndex(
    [
      post("tools", "technology", "2026-01-01", "Testing Tools in 2026 [Updated]", {
        seo: { metaDesc: "Line one\n  line &amp; two" },
      }),
    ],
    noRedirects,
  );
  const text = formatArticlesTxt(index);
  assert.match(text, /- \[Testing Tools in 2026 \\\[Updated\\\]\]\(https:\/\/keploy\.io\/blog\/technology\/tools\): Line one line & two\n/);
});

test("an out-of-range numeric entity is left as written instead of throwing", () => {
  const index = buildIndex(
    [
      post("good", "technology", "2026-01-02", "Good &#8217; &#x1F600;"),
      post("bad", "technology", "2026-01-01", "Bad &#9999999999;"),
      post("surrogate", "technology", "2026-01-01", "Half &#xD800;"),
    ],
    noRedirects,
  );
  const titles = index.get("technology")!.map((a) => a.title);
  assert.deepEqual(titles, ["Good \u2019 \u{1F600}", "Bad &#9999999999;", "Half &#xD800;"]);
  assert.match(formatLlmsTxt(index), /\[Bad &#9999999999;\]/);
});

test("llms.txt is the preface, the newest articles per category and a link to the rest", () => {
  const posts = Array.from({ length: LATEST_PER_CATEGORY + 5 }, (_, i) =>
    post(`p${String(i).padStart(3, "0")}`, "technology", `2026-01-${String((i % 28) + 1).padStart(2, "0")}T${String(i % 24).padStart(2, "0")}:00:00`),
  );
  const index = buildIndex(posts, noRedirects);
  const text = formatLlmsTxt(index);
  assert.ok(text.startsWith(LLMS_PREFACE.trim()));
  assert.equal((text.match(/^- \[p\d+\]/gm) || []).length, LATEST_PER_CATEGORY);
  assert.ok(text.includes(`## Optional\n\n- [Every article](${LLMS_ARTICLES_URL})`));
  assert.equal((formatArticlesTxt(index).match(/^- \[p\d+\]/gm) || []).length, posts.length);
});

test("the preface is safe inside its template literal", () => {
  assert.ok(!LLMS_PREFACE.includes("`"));
  assert.ok(LLMS_PREFACE.trim().startsWith("# Keploy Blog"));
});

test("the route is wired: rewrites point at the API and no static file shadows them", async () => {
  process.env.WORDPRESS_API_URL ||= "https://wp.keploy.io/graphql";
  const config = require("../../next.config.js");
  const rewrites = await config.rewrites();
  assert.ok(rewrites.some((r: any) => r.source === "/llms.txt" && r.destination === "/api/llms-txt"));
  assert.ok(rewrites.some((r: any) => r.source === "/llms-articles.txt" && r.destination.startsWith("/api/llms-txt")));
  for (const file of ["llms.txt", "llms-articles.txt"]) {
    assert.ok(!existsSync(path.join(__dirname, "../../public", file)), `public/${file} would shadow the rewrite`);
  }
});

// ---- fetchAllPosts ------------------------------------------------------

type Reply = { status?: number; body?: unknown };
function fakeFetch(replies: Reply[], delayMs = 0) {
  const calls: any[] = [];
  const impl = (async (_url: string, init: any) => {
    calls.push(JSON.parse(init.body).variables);
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    const r = replies[Math.min(calls.length - 1, replies.length - 1)];
    return new Response(JSON.stringify(r.body ?? {}), { status: r.status ?? 200 });
  }) as unknown as typeof fetch;
  return { impl, calls };
}
const page = (nodes: WpPost[], endCursor: string | null) => ({
  data: { posts: { nodes, pageInfo: { hasNextPage: !!endCursor, endCursor } } },
});

test("follows the cursor to the last page", async () => {
  const { impl, calls } = fakeFetch([
    { body: page([post("a", "technology", "2026-01-01")], "c1") },
    { body: page([post("b", "technology", "2026-01-02")], null) },
  ]);
  const posts = await fetchAllPosts("http://wp", { fetchImpl: impl, retryDelayMs: 0 });
  assert.equal(posts.length, 2);
  assert.deepEqual(calls, [{ after: null }, { after: "c1" }]);
});

test("stops on a repeated cursor instead of looping", async () => {
  const { impl } = fakeFetch([{ body: page([post("a", "technology", "2026-01-01")], "same") }]);
  await assert.rejects(fetchAllPosts("http://wp", { fetchImpl: impl, retryDelayMs: 0 }), /repeated the cursor/);
});

test("retries 5xx but not 4xx or GraphQL errors", async () => {
  const fivexx = fakeFetch([{ status: 502 }]);
  await assert.rejects(fetchAllPosts("http://wp", { fetchImpl: fivexx.impl, retryDelayMs: 0 }), /HTTP 502/);
  assert.equal(fivexx.calls.length, 3);

  const fourxx = fakeFetch([{ status: 403 }]);
  await assert.rejects(fetchAllPosts("http://wp", { fetchImpl: fourxx.impl, retryDelayMs: 0 }), /HTTP 403/);
  assert.equal(fourxx.calls.length, 1);

  const gql = fakeFetch([{ body: { errors: [{ message: "bad field" }] } }]);
  await assert.rejects(fetchAllPosts("http://wp", { fetchImpl: gql.impl, retryDelayMs: 0 }), /bad field/);
  assert.equal(gql.calls.length, 1);
});

test("retries when the body cannot be read", async () => {
  let calls = 0;
  const impl = (async () => {
    calls++;
    if (calls === 1) {
      return { status: 200, ok: true, json: async () => { throw new TypeError("terminated"); } };
    }
    return new Response(JSON.stringify(page([post("a", "technology", "2026-01-01")], null)));
  }) as unknown as typeof fetch;
  const posts = await fetchAllPosts("http://wp", { fetchImpl: impl, retryDelayMs: 0 });
  assert.equal(calls, 2);
  assert.equal(posts.length, 1);
});

test("refuses an empty blog", async () => {
  const { impl } = fakeFetch([{ body: page([], null) }]);
  await assert.rejects(fetchAllPosts("http://wp", { fetchImpl: impl, retryDelayMs: 0 }), /0 posts/);
});

test("stops at the deadline: no page starts after it", async () => {
  // Every page is 40ms and says another follows; the budget is 100ms.
  let n = 0;
  const impl = (async (_url: string, init: any) => {
    n++;
    await new Promise((r) => setTimeout(r, 40));
    return new Response(JSON.stringify(page([post(`p${n}`, "technology", "2026-01-01")], `c${n}`)));
  }) as unknown as typeof fetch;
  const started = Date.now();
  await assert.rejects(
    fetchAllPosts("http://wp", { fetchImpl: impl, retryDelayMs: 0, deadlineMs: 100 }),
    /did not finish within the 100ms deadline/,
  );
  assert.ok(n <= 3, `started ${n} pages`);
  assert.ok(Date.now() - started < 1000);
});

test("cuts a hanging request off at the time left before the deadline", async () => {
  const impl = ((_url: string, init: any) =>
    new Promise((_, reject) => {
      init.signal.addEventListener("abort", () =>
        reject(Object.assign(new Error("aborted"), { name: "AbortError" })),
      );
    })) as unknown as typeof fetch;
  const started = Date.now();
  await assert.rejects(
    fetchAllPosts("http://wp", { fetchImpl: impl, retryDelayMs: 0, deadlineMs: 80 }),
    /deadline \(last error: WPGraphQL timed out after \d+ms\)/,
  );
  assert.ok(Date.now() - started < 1000);
});

test("fetches excerpts only for posts with no SEO description", async () => {
  const posts = [
    post("has-meta", "technology", "2026-01-01", "Has Meta", { excerpt: null, seo: { metaDesc: "Meta" } }),
    post("no-meta", "technology", "2026-01-02", "No Meta", { excerpt: null }),
  ];
  const { impl, calls } = fakeFetch([
    { body: { data: { posts: { nodes: [{ slug: "no-meta", excerpt: "<p>The excerpt</p>" }] } } } },
  ]);
  await fillMissingExcerpts(posts, "http://wp", { fetchImpl: impl, retryDelayMs: 0 });
  assert.deepEqual(calls, [{ names: ["no-meta"] }]);
  assert.equal(posts[1].excerpt, "<p>The excerpt</p>");
  assert.equal(posts[0].excerpt, null);

  const none = fakeFetch([]);
  await fillMissingExcerpts([posts[0]], "http://wp", { fetchImpl: none.impl });
  assert.equal(none.calls.length, 0);
});

// ---- In-memory index and the route ---------------------------------------

const onePage = () => fakeFetch([{ body: page([post("a", "technology", "2026-01-01", "A", { seo: { metaDesc: "M" } })], null) }], 20);

test("both files share one in-flight WordPress fetch, reused until the TTL", async () => {
  clearLlmsIndexCache();
  const { impl, calls } = onePage();
  const opts = { endpoint: "http://wp", fetchImpl: impl, retryDelayMs: 0 };
  const [a, b] = await Promise.all([getLlmsIndex(opts), getLlmsIndex(opts)]);
  assert.equal(a, b);
  await getLlmsIndex(opts);
  assert.equal(calls.length, 1);
  await getLlmsIndex({ ...opts, ttlMs: 0 });
  assert.equal(calls.length, 2);
  clearLlmsIndexCache();
});

test("a failed build is not cached; WordPress is asked again after the retry wait", async () => {
  clearLlmsIndexCache();
  const failing = fakeFetch([{ status: 403 }]);
  await assert.rejects(getLlmsIndex({ endpoint: "http://wp", fetchImpl: failing.impl }), /HTTP 403/);
  const { impl, calls } = onePage();
  // Within the wait the same failure comes back at once, without a request.
  await assert.rejects(getLlmsIndex({ endpoint: "http://wp", fetchImpl: impl }), /HTTP 403/);
  assert.equal(calls.length, 0);
  const index = await getLlmsIndex({ endpoint: "http://wp", fetchImpl: impl, retryAfterMs: 0 });
  assert.equal(calls.length, 1);
  assert.equal(index.get("technology")!.length, 1);
  clearLlmsIndexCache();
});

function fakeRes() {
  const res: any = { headers: {} as Record<string, string>, statusCode: 0, body: "" };
  res.setHeader = (k: string, v: string) => ((res.headers[k.toLowerCase()] = v), res);
  res.status = (code: number) => ((res.statusCode = code), res);
  res.send = (body: string) => ((res.body = body), res);
  return res;
}

const failingIndex = () =>
  getLlmsIndex({ endpoint: "http://wp", fetchImpl: fakeFetch([{ status: 502 }]).impl, retryDelayMs: 0, ttlMs: 0, retryAfterMs: 0 });

test("WordPress down, no index yet: llms-articles.txt is 503, no-store, text/plain", async () => {
  clearLlmsIndexCache();
  const res = fakeRes();
  await createLlmsTxtHandler(failingIndex)({ query: { file: "articles" } } as any, res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.headers["cache-control"], "no-store");
  assert.match(res.headers["content-type"], /^text\/plain/);
  assert.match(res.body, /temporarily unavailable: WPGraphQL returned HTTP 502/);
  clearLlmsIndexCache();
});

test("WordPress down, no index yet: llms.txt is 200 with just the preface, no-store", async () => {
  clearLlmsIndexCache();
  const res = fakeRes();
  await createLlmsTxtHandler(failingIndex)({ query: {} } as any, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers["cache-control"], "no-store");
  assert.equal(res.headers["x-llms-fallback"], "preface");
  assert.match(res.headers["content-type"], /^text\/plain/);
  assert.equal(res.body, LLMS_PREFACE.trim() + "\n");
  assert.ok(!res.body.includes("## Latest Articles"));
  clearLlmsIndexCache();
});

test("WordPress down after a good build: both files serve the last good index, no-store", async () => {
  clearLlmsIndexCache();
  const { impl } = onePage();
  const good = await getLlmsIndex({ endpoint: "http://wp", fetchImpl: impl, ttlMs: 0 });
  await assert.rejects(failingIndex(), /HTTP 502/);
  // The failed refresh does not clear the last good index.
  assert.equal(getLastGoodLlmsIndex(), good);
  for (const [query, expected] of [
    [{}, formatLlmsTxt(good)],
    [{ file: "articles" }, formatArticlesTxt(good)],
  ] as const) {
    const res = fakeRes();
    await createLlmsTxtHandler(failingIndex)({ query } as any, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers["cache-control"], "no-store");
    assert.equal(res.headers["x-llms-fallback"], "last-good");
    assert.equal(res.body, expected);
  }
  clearLlmsIndexCache();
});

test("the route serves llms-articles.txt with the edge cache header", async () => {
  const { impl } = onePage();
  const handler = createLlmsTxtHandler(() =>
    getLlmsIndex({ endpoint: "http://wp", fetchImpl: impl, ttlMs: 0 }),
  );
  const res = fakeRes();
  await handler({ query: { file: "articles", monitor: "x" } } as any, res);
  assert.equal(res.statusCode, 200);
  assert.match(res.headers["cache-control"], /s-maxage=3600/);
  assert.ok(res.body.startsWith("# Keploy Blog: every article"));
  clearLlmsIndexCache();
});

// A fetch that never answers, but stops when its request is aborted.
const hangingFetch = ((_url: string, init: any) =>
  new Promise((_, reject) => {
    init.signal.addEventListener("abort", () =>
      reject(Object.assign(new Error("aborted"), { name: "AbortError" })),
    );
  })) as unknown as typeof fetch;

test("the route's deadline leaves room under CloudFront's 30s origin timeout", () => {
  assert.ok(DEFAULT_DEADLINE_MS <= 25000, `deadline ${DEFAULT_DEADLINE_MS}ms`);
  // A hang still gets a second attempt before the deadline.
  assert.ok(DEFAULT_ATTEMPT_TIMEOUT_MS * 2 + 1000 < DEFAULT_DEADLINE_MS);
});

test("WordPress hanging on every request: the route falls back by the deadline", async () => {
  // Scaled down: 100ms per attempt, 250ms in all (the real ones are 10s and 25s).
  for (const [query, status] of [
    [{}, 200],
    [{ file: "articles" }, 503],
  ] as const) {
    clearLlmsIndexCache();
    const handler = createLlmsTxtHandler(
      () =>
        getLlmsIndex({
          endpoint: "http://wp",
          fetchImpl: hangingFetch,
          retryDelayMs: 10,
          attemptTimeoutMs: 100,
          deadlineMs: 250,
          ttlMs: 0,
          retryAfterMs: 0,
        }),
      getLastGoodLlmsIndex,
      10000, // the handler's own cap stays out of the way: the build deadline answers
    );
    const res = fakeRes();
    const started = Date.now();
    await handler({ query } as any, res);
    const elapsed = Date.now() - started;
    assert.ok(elapsed >= 200 && elapsed < 600, `answered after ${elapsed}ms`);
    assert.equal(res.statusCode, status);
    assert.equal(res.headers["cache-control"], "no-store");
    if (status === 200) assert.equal(res.headers["x-llms-fallback"], "preface");
    else assert.match(res.body, /temporarily unavailable: .*WPGraphQL timed out/);
  }
  clearLlmsIndexCache();
});

test("the route stops waiting at its own deadline even if a request ignores its abort", async () => {
  clearLlmsIndexCache();
  const handler = createLlmsTxtHandler(() => new Promise(() => {}), getLastGoodLlmsIndex, 100);
  const res = fakeRes();
  const started = Date.now();
  await handler({ query: {} } as any, res);
  const elapsed = Date.now() - started;
  assert.ok(elapsed >= 90 && elapsed < 500, `answered after ${elapsed}ms`);
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers["x-llms-fallback"], "preface");
  assert.equal(res.headers["cache-control"], "no-store");
});

// ---- llms-full.txt links ------------------------------------------------

test("flags llms-full.txt post links that redirect or are gone", () => {
  const map = buildRedirectMap([], [{ source: "/community/old", destination: "/community/new" }]);
  const index = buildIndex([post("new", "community", "2026-01-01"), post("kept", "technology", "2026-01-01")], map);
  const problems = findStalePostLinks(
    [
      "https://keploy.io/blog/community/old",
      "https://keploy.io/blog/technology/kept.",
      "https://keploy.io/blog/technology/deleted",
      "**https://keploy.io/blog/technology/kept**",
      "https://keploy.io/blog/authors/someone/",
    ].join("\n"),
    index,
    map,
  );
  assert.deepEqual(problems, [
    "https://keploy.io/blog/community/old redirects; link https://keploy.io/blog/community/new instead",
    "https://keploy.io/blog/technology/deleted is not a published post",
  ]);
});
