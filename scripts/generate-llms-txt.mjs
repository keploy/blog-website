// generate-llms-txt.mjs
//
// Keeps public/llms.txt and public/llms-full.txt in step with the posts in
// WordPress.
//
//   npm run generate:llms-txt   rewrite the "## Articles" index of llms.txt
//   npm run validate:llms-txt   CI: fail if either file is out of date
//
// public/llms.txt is two parts:
//   - everything above "## Articles" is hand-written and kept verbatim;
//   - "## Articles" and below is generated: every published post, grouped by
//     category, newest first, linked at its final URL (after the site's own
//     redirects) with its SEO meta description.
//
// public/llms-full.txt is all hand-written. It is not rewritten, only
// checked: every post URL in it must be a published post at that exact URL,
// not a redirect and not a deleted post.
//
// Post content lives in WordPress, so a post published or retitled there
// makes the committed index stale without any change in this repository. The
// check then fails on the next pull request until someone runs
// `npm run generate:llms-txt` and commits the result. It needs no secrets:
// WPGraphQL is public.

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const LLMS_TXT_PATH = path.join(repoRoot, "public", "llms.txt");
const LLMS_FULL_TXT_PATH = path.join(repoRoot, "public", "llms-full.txt");

const DEFAULT_WORDPRESS_API_URL = "https://wp.keploy.io/graphql";
// next.config.js, imported by generate-sitemap.mjs for its redirects, refuses
// to load without this, so set the public default before importing it.
process.env.WORDPRESS_API_URL ||= DEFAULT_WORDPRESS_API_URL;
const { loadRedirectMap, resolveLoc, normalizePath } = await import(
  "./generate-sitemap.mjs"
);

const MAIN_SITE_URL = "https://keploy.io";
const ARTICLES_HEADING = "## Articles";
const PAGE_SIZE = 100;
const FETCH_TIMEOUT_MS = 20000;
const FETCH_ATTEMPTS = 3;
const MAX_DESCRIPTION = 200;
// Order and labels of the category groups in the index.
const CATEGORIES = [
  { slug: "technology", label: "Technology" },
  { slug: "community", label: "Community" },
];
const CATEGORY_SLUGS = new Set(CATEGORIES.map((c) => c.slug));

const POSTS_QUERY = `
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

async function fetchPostsPage(endpoint, after) {
  let lastError;
  for (let attempt = 1; attempt <= FETCH_ATTEMPTS; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: POSTS_QUERY, variables: { after } }),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`WPGraphQL returned HTTP ${res.status}`);
      const json = await res.json();
      if (json.errors?.length) {
        throw new Error(
          `WPGraphQL errors: ${json.errors.map((e) => e.message).join("; ")}`,
        );
      }
      if (!json.data?.posts) throw new Error("WPGraphQL returned no posts field");
      return json.data.posts;
    } catch (error) {
      lastError =
        error.name === "AbortError"
          ? new Error(`WPGraphQL timed out after ${FETCH_TIMEOUT_MS}ms`)
          : error;
      if (attempt < FETCH_ATTEMPTS) {
        await new Promise((r) => setTimeout(r, 2000 * attempt));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError;
}

async function fetchAllPosts(endpoint) {
  const posts = [];
  let after = null;
  for (;;) {
    const page = await fetchPostsPage(endpoint, after);
    posts.push(...(page.nodes ?? []).filter(Boolean));
    if (!page.pageInfo?.hasNextPage) break;
    if (!page.pageInfo.endCursor) {
      throw new Error("WPGraphQL said another page exists but sent no endCursor");
    }
    after = page.pageInfo.endCursor;
  }
  return posts;
}

const ENTITIES = {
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

function decodeEntities(s) {
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, code) => {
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

/** One line of plain text: no tags, entities, brackets or line breaks. */
function clean(s) {
  return decodeEntities(String(s ?? "").replace(/<[^>]*>/g, " "))
    .replace(/\[…\]|\[\.\.\.\]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function truncate(s, max) {
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, "")}…`;
}

function describe(post) {
  const meta = clean(post.seo?.metaDesc);
  const text = meta || clean(post.excerpt).replace(/^Table of Contents\s*/i, "");
  return truncate(text, MAX_DESCRIPTION);
}

/**
 * Every published post at its final URL, bucketed by the category that URL
 * lives under. Also returns the set of final post URLs, for checking
 * llms-full.txt.
 */
function buildIndex(posts, redirectMap) {
  const byCategory = new Map(CATEGORIES.map((c) => [c.slug, []]));
  const seen = new Set();
  for (const post of posts) {
    const filedUnder = (post.categories?.nodes ?? [])
      .map((n) => n?.slug)
      .find((slug) => CATEGORY_SLUGS.has(slug));
    if (!filedUnder || !post.slug) continue;
    const url = resolveLoc(
      `${MAIN_SITE_URL}/blog/${filedUnder}/${post.slug}`,
      redirectMap,
      MAIN_SITE_URL,
    );
    if (seen.has(url)) continue;
    seen.add(url);
    const m = url.match(/^https:\/\/keploy\.io\/blog\/([^/]+)\//);
    const category = m && CATEGORY_SLUGS.has(m[1]) ? m[1] : filedUnder;
    byCategory.get(category).push({
      url,
      title: clean(post.title).replace(/[[\]]/g, "") || post.slug,
      description: describe(post),
      date: String(post.date ?? ""),
    });
  }
  for (const list of byCategory.values()) {
    // Newest first; the URL breaks ties so the order is stable.
    list.sort((a, b) => b.date.localeCompare(a.date) || a.url.localeCompare(b.url));
  }
  return { byCategory, postUrls: seen };
}

function formatArticles(byCategory) {
  const total = [...byCategory.values()].reduce((n, l) => n + l.length, 0);
  const out = [
    ARTICLES_HEADING,
    "",
    `Every published article (${total}), newest first. This section is generated from WordPress by scripts/generate-llms-txt.mjs; do not edit it by hand.`,
  ];
  for (const { slug, label } of CATEGORIES) {
    const list = byCategory.get(slug);
    out.push("", `### ${label} (${list.length})`, "");
    for (const p of list) {
      out.push(`- [${p.title}](${p.url})${p.description ? `: ${p.description}` : ""}`);
    }
  }
  return out.join("\n") + "\n";
}

function spliceArticles(existing, articles) {
  const idx = existing.indexOf(`\n${ARTICLES_HEADING}\n`);
  const preface = idx === -1 ? existing.replace(/\s*$/, "\n") : existing.slice(0, idx + 1);
  return `${preface}\n${articles}`.replace(/\n{3,}/g, "\n\n");
}

/** Post URLs in llms-full.txt that are not a published post at that URL. */
function findStaleLinks(text, postUrls, redirectMap) {
  const problems = [];
  const seen = new Set();
  for (const m of text.matchAll(/https:\/\/keploy\.io\/blog\/[^\s)<>"'`\]]+/g)) {
    const url = m[0].replace(/[.,;:]+$/, "");
    if (seen.has(url)) continue;
    seen.add(url);
    const p = normalizePath(url.slice(MAIN_SITE_URL.length));
    const parts = p.split("/").filter(Boolean); // ["blog", category, slug]
    if (parts.length !== 3 || !CATEGORY_SLUGS.has(parts[1])) continue;
    const exact = `${MAIN_SITE_URL}${p}`;
    if (postUrls.has(exact)) continue;
    const final = resolveLoc(exact, redirectMap, MAIN_SITE_URL);
    problems.push(
      final !== exact && postUrls.has(final)
        ? `${url} redirects; link ${final} instead`
        : `${url} is not a published post`,
    );
  }
  return problems;
}

/** Lines only in `a`, and lines only in `b`, for a short drift report. */
function lineDiff(a, b) {
  const as = new Set(a.split("\n"));
  const bs = new Set(b.split("\n"));
  return {
    removed: [...as].filter((l) => l.trim() && !bs.has(l)),
    added: [...bs].filter((l) => l.trim() && !as.has(l)),
  };
}

async function main() {
  const check = process.argv.includes("--check");
  const endpoint = process.env.WORDPRESS_API_URL;

  const [posts, redirectMap, llmsTxt, llmsFull] = await Promise.all([
    fetchAllPosts(endpoint),
    loadRedirectMap(),
    readFile(LLMS_TXT_PATH, "utf8"),
    readFile(LLMS_FULL_TXT_PATH, "utf8"),
  ]);
  if (posts.length === 0) {
    throw new Error("WPGraphQL returned 0 posts; refusing to write an empty index");
  }

  const { byCategory, postUrls } = buildIndex(posts, redirectMap);
  const next = spliceArticles(llmsTxt, formatArticles(byCategory));
  const staleLinks = findStaleLinks(llmsFull, postUrls, redirectMap);

  if (!check) {
    if (next !== llmsTxt) await writeFile(LLMS_TXT_PATH, next, "utf8");
    console.log(
      `[llms-txt] ${next !== llmsTxt ? "wrote" : "unchanged:"} public/llms.txt (${postUrls.size} articles)`,
    );
    if (staleLinks.length) {
      console.error(
        `[llms-txt] fix these links in public/llms-full.txt by hand:\n` +
          staleLinks.map((s) => `  - ${s}`).join("\n"),
      );
      process.exitCode = 1;
    }
    return;
  }

  let failed = false;
  if (next !== llmsTxt) {
    failed = true;
    const { removed, added } = lineDiff(llmsTxt, next);
    console.error("[llms-txt] public/llms.txt is out of date with WordPress.");
    for (const l of removed.slice(0, 50)) console.log(`- ${l}`);
    for (const l of added.slice(0, 50)) console.log(`+ ${l}`);
    if (removed.length + added.length > 100) {
      console.log(`… ${removed.length + added.length - 100} more changed lines`);
    }
  }
  if (staleLinks.length) {
    failed = true;
    console.error(
      `[llms-txt] ${staleLinks.length} stale link(s) in public/llms-full.txt:\n` +
        staleLinks.map((s) => `  - ${s}`).join("\n"),
    );
  }
  if (failed) {
    console.error(
      "[llms-txt] FAILED. Run `npm run generate:llms-txt`, fix any llms-full.txt link it lists, and commit public/llms.txt and public/llms-full.txt.",
    );
    process.exitCode = 1;
    return;
  }
  console.log(
    `[llms-txt] OK: public/llms.txt lists all ${postUrls.size} published articles and every post link in public/llms-full.txt resolves.`,
  );
}

main().catch((error) => {
  console.error("[llms-txt] Failed:", error);
  process.exitCode = 1;
});
