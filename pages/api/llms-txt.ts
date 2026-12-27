import type { NextApiRequest, NextApiResponse } from "next";
import {
  formatArticlesTxt,
  formatLlmsTxt,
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
//     the first request after a deploy waits for a full build.
//   - Memory: the query string is part of the edge cache key, so
//     /blog/llms.txt?x=<random> always misses the edge. getLlmsIndex keeps one
//     index per warm instance for 10 minutes, with one shared in-flight fetch
//     for both files, so those misses do not each reach WordPress.
export function createLlmsTxtHandler(loadIndex: () => Promise<LlmsIndex> = () => getLlmsIndex()) {
  return async function handler(req: NextApiRequest, res: NextApiResponse) {
    try {
      const byCategory = await loadIndex();
      const body =
        req.query.file === "articles"
          ? formatArticlesTxt(byCategory)
          : formatLlmsTxt(byCategory);
      // Public, identical for every visitor; keep serving the last good copy
      // while a refresh runs.
      res.setHeader(
        "Cache-Control",
        "public, s-maxage=3600, stale-while-revalidate=86400"
      );
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.status(200).send(body);
    } catch (e: any) {
      // Never cache a failure: the edge keeps the last good copy, if it has one.
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.status(503).send(`llms.txt is temporarily unavailable: ${e?.message || "WordPress did not answer"}\n`);
    }
  };
}

export default createLlmsTxtHandler();
