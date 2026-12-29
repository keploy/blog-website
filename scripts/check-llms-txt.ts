// check-llms-txt.ts
//
// Scheduled check of the blog's llms files (.github/workflows/llms-txt.yml).
// Not a pull request check: it depends on WordPress and on the live site,
// neither of which a pull request changes.
//
//   npm run check:llms-txt           post links in public/llms-full.txt
//   npm run check:llms-txt -- --live also the live /blog/llms.txt and
//                                    /blog/llms-articles.txt
//
// public/llms-full.txt is hand-written, so a post deleted, unpublished or
// moved in WordPress leaves a stale link there; this lists each one with its
// fix. --live confirms the deployed route answers with the full llms.txt (not
// the preface-only fallback) and lists every published article. It adds a unique query string so the request misses the edge cache
// and runs the real function (the function's in-memory copy may still be up
// to 10 minutes old).

import { readFileSync } from "node:fs";
import path from "node:path";
import {
  LATEST_ARTICLES_HEADING,
  LLMS_ARTICLES_URL,
  LLMS_TXT_URL,
  WORDPRESS_API_URL,
  buildIndex,
  fetchAllPosts,
  findStalePostLinks,
} from "../lib/llms-txt";
import { LLMS_PREFACE } from "../lib/llms-preface";

const live = process.argv.includes("--live");
/**
 * Posts this new may not be listed yet: the function keeps its index for 10
 * minutes, and WordPress dates are in the site's time zone, not UTC.
 */
const CACHE_GRACE_MS = 2 * 60 * 60 * 1000;
/** A query string no one else uses, so the edge cannot answer from cache. */
const MONITOR_QUERY = `?monitor=${process.env.GITHUB_RUN_ID ?? "local"}-${Date.now()}`;

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { "User-Agent": "keploy-blog-llms-check" } });
  if (!res.ok) throw new Error(`${url} answered HTTP ${res.status}`);
  return res.text();
}

async function main() {
  // No CDN timeout to meet here, unlike the route (25s): allow a slow
  // WordPress more time per request and in all.
  const posts = await fetchAllPosts(WORDPRESS_API_URL, { deadlineMs: 120000, attemptTimeoutMs: 30000 });
  const byCategory = buildIndex(posts);
  const articles = Array.from(byCategory.values()).flat();
  const problems: string[] = [];

  const llmsFull = readFileSync(path.join(process.cwd(), "public", "llms-full.txt"), "utf8");
  for (const p of findStalePostLinks(llmsFull, byCategory)) {
    problems.push(`public/llms-full.txt: ${p}`);
  }

  if (live) {
    const [llmsTxt, articlesTxt] = await Promise.all([
      fetchText(LLMS_TXT_URL + MONITOR_QUERY),
      fetchText(LLMS_ARTICLES_URL + MONITOR_QUERY),
    ]);
    const firstLine = LLMS_PREFACE.trim().split("\n")[0];
    if (!llmsTxt.startsWith(firstLine)) {
      problems.push(`${LLMS_TXT_URL} does not start with the preface in lib/llms-preface.ts`);
    }
    // The route answers 200 with the preface alone when WordPress fails and
    // it has no index, so a 200 is not enough.
    if (!llmsTxt.includes(`\n${LATEST_ARTICLES_HEADING}\n`)) {
      problems.push(`${LLMS_TXT_URL} has no "${LATEST_ARTICLES_HEADING}" section (the preface-only fallback: WordPress failed)`);
    }
    const cutoff = new Date(Date.now() - CACHE_GRACE_MS).toISOString();
    for (const a of articles) {
      if (a.date < cutoff && !articlesTxt.includes(`](${a.url})`)) {
        problems.push(`${LLMS_ARTICLES_URL} does not list ${a.url}`);
      }
    }
  }

  if (problems.length) {
    console.error(`[llms-txt] ${problems.length} problem(s):`);
    for (const p of problems.slice(0, 100)) console.error(`  - ${p}`);
    process.exitCode = 1;
    return;
  }
  console.log(
    `[llms-txt] OK: ${articles.length} published articles; every post link in public/llms-full.txt resolves` +
      (live ? "; the live llms.txt and llms-articles.txt list them all." : "."),
  );
}

main().catch((error) => {
  console.error("[llms-txt] Failed:", error);
  process.exitCode = 1;
});
