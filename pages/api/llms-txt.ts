import type { NextApiRequest, NextApiResponse } from "next";
import {
  buildIndex,
  fetchAllPosts,
  formatArticlesTxt,
  formatLlmsTxt,
} from "../../lib/llms-txt";

const API_URL =
  process.env.WORDPRESS_API_URL || process.env.NEXT_PUBLIC_WORDPRESS_API_URL;

// Serves /blog/llms.txt and /blog/llms-articles.txt (rewrites in
// next.config.js), built from WordPress on request so the article lists are
// never stale. See lib/llms-txt.ts.
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const byCategory = buildIndex(await fetchAllPosts(API_URL));
    const body =
      req.query.file === "articles"
        ? formatArticlesTxt(byCategory)
        : formatLlmsTxt(byCategory);
    // Public, identical for every visitor: cache at the edge so WordPress is
    // asked about once an hour, and keep serving the last good copy while a
    // refresh runs.
    res.setHeader(
      "Cache-Control",
      "public, s-maxage=3600, stale-while-revalidate=86400"
    );
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.status(200).send(body);
  } catch (e: any) {
    // Never cache a failure: the edge keeps the last good copy instead.
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.status(503).send(`llms.txt is temporarily unavailable: ${e?.message || "WordPress did not answer"}\n`);
  }
}
