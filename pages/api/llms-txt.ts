import type { NextApiRequest, NextApiResponse } from "next";
import {
  DEFAULT_DEADLINE_MS,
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
// Time: one build is 12-14s against live WordPress (6 sequential pages of
// 100 posts). keploy.io/blog sits behind CloudFront, whose default origin
// timeout is 30s, so a request must be answered well before that or the
// visitor gets a 504 instead of the fallback. The build stops at a 25s
// deadline (DEFAULT_DEADLINE_MS, also when WordPress hangs), and the handler
// stops waiting at the same point even if a request ignores its abort.
// maxDuration sits well above that, so the function itself never times out.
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
  responseDeadlineMs: number = DEFAULT_DEADLINE_MS,
) {
  return async function handler(req: NextApiRequest, res: NextApiResponse) {
    const articles = req.query.file === "articles";
    const format = articles ? formatArticlesTxt : formatLlmsTxt;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const index = await Promise.race([
        loadIndex(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`WordPress did not answer within ${responseDeadlineMs}ms`)),
            responseDeadlineMs,
          );
        }),
      ]);
      const body = format(index);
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
    } finally {
      clearTimeout(timer);
    }
  };
}

export default createLlmsTxtHandler();
