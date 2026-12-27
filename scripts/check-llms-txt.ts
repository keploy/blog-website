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
// fix. --live confirms the deployed route answers and lists every published
// article (the edge may lag WordPress by its one-hour cache).

import { readFileSync } from "node:fs";
import path from "node:path";
import {
  LLMS_ARTICLES_URL,
  LLMS_TXT_URL,
  buildIndex,
  fetchAllPosts,
  findStalePostLinks,
} from "../lib/llms-txt";
import { LLMS_PREFACE } from "../lib/llms-preface";

const endpoint = process.env.WORDPRESS_API_URL || "https://wp.keploy.io/graphql";
const live = process.argv.includes("--live");
/** Posts published within the edge cache window may not be live yet. */
const CACHE_GRACE_MS = 2 * 60 * 60 * 1000;

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { "User-Agent": "keploy-blog-llms-check" } });
  if (!res.ok) throw new Error(`${url} answered HTTP ${res.status}`);
  return res.text();
}

async function main() {
  const posts = await fetchAllPosts(endpoint);
  const byCategory = buildIndex(posts);
  const articles = Array.from(byCategory.values()).flat();
  const problems: string[] = [];

  const llmsFull = readFileSync(path.join(process.cwd(), "public", "llms-full.txt"), "utf8");
  for (const p of findStalePostLinks(llmsFull, byCategory)) {
    problems.push(`public/llms-full.txt: ${p}`);
  }

  if (live) {
    const [llmsTxt, articlesTxt] = await Promise.all([
      fetchText(LLMS_TXT_URL),
      fetchText(LLMS_ARTICLES_URL),
    ]);
    const firstLine = LLMS_PREFACE.trim().split("\n")[0];
    if (!llmsTxt.startsWith(firstLine)) {
      problems.push(`${LLMS_TXT_URL} does not start with the preface in lib/llms-preface.ts`);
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
