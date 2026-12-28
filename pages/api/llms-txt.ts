import type { NextApiRequest, NextApiResponse } from "next";
import {
  formatArticlesTxt,
  formatLlmsTxt,
  formatPrefaceOnlyLlmsTxt,
  getLastGoodLlmsIndex,
  getLlmsIndex,
  type LlmsIndex,
} from "../../lib/llms-txt";

// Serves /blog/llms.txt and /blog/llms-articles.txt (rewrites in
// next.config.js), built from WordPress on request so the article lists are
// never stale. See lib/llms-txt.ts.
//
// Time: one build is about 12s against live WordPress (6 sequential pages of
// 100 posts) and fetchAllPosts gives up at a 45s deadline, so the ceiling sits
// above both and the function can still answer 503 instead of timing out.
// This MUST be `export const config = { maxDuration }` (see
// pages/api/blog-lead-notify.ts): a bare `export const maxDuration` is ignored
// for Pages Router routes.
export const config = { maxDuration: 60 };

// Caching:
//   - Edge: s-maxage below, so WordPress is asked about once an hour per
//     region. The edge cache is cleared on each deploy and is per region, so
//     the first request after a deploy waits for a full build;
//     .github/workflows/llms-txt-warm.yml makes that request once after each
//     production deploy.
//   - Memory: the query string is part of the edge cache key, so
//     /blog/llms.txt?x=<random> always misses the edge. getLlmsIndex keeps one
//     index per warm instance for 10 minutes, with one shared in-flight fetch
//     for both files, so those misses do not each reach WordPress.
//
// When WordPress fails:
//   - either file: the last index this instance built, if it has one;
//   - llms.txt without one: 200 with just the hand-written preface, which
//     needs nothing from WordPress;
//   - llms-articles.txt without one: 503, since it is nothing but the list.
// Every fallback is no-store, so the edge never keeps a stale or short copy
// in place of the full one, and X-Llms-Fallback says which one it was.
const FULL_CACHE = "public, s-maxage=3600, stale-while-revalidate=86400";

export function createLlmsTxtHandler(
  loadIndex: () => Promise<LlmsIndex> = () => getLlmsIndex(),
  lastGoodIndex: () => LlmsIndex | null = getLastGoodLlmsIndex,
) {
  return async function handler(req: NextApiRequest, res: NextApiResponse) {
    const articles = req.query.file === "articles";
    const format = articles ? formatArticlesTxt : formatLlmsTxt;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    try {
      const body = format(await loadIndex());
      // Public, identical for every visitor; keep serving the last good copy
      // while a refresh runs.
      res.setHeader("Cache-Control", FULL_CACHE);
      res.status(200).send(body);
    } catch (e: any) {
      res.setHeader("Cache-Control", "no-store");
      const lastGood = lastGoodIndex();
      if (lastGood) {
        res.setHeader("X-Llms-Fallback", "last-good");
        res.status(200).send(format(lastGood));
      } else if (!articles) {
        res.setHeader("X-Llms-Fallback", "preface");
        res.status(200).send(formatPrefaceOnlyLlmsTxt());
      } else {
        res.status(503).send(`llms-articles.txt is temporarily unavailable: ${e?.message || "WordPress did not answer"}\n`);
      }
    }
  };
}

export default createLlmsTxtHandler();
