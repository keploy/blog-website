import type { NextApiRequest, NextApiResponse } from "next";
import { getAuthorProfile } from "../../lib/api";

/**
 * GET /api/author-profile?name=<ppmaAuthorName>
 *
 * Feeds the author hover popup on blog cards with the avatar + short bio that
 * individual post pages already show. Public and identical for every visitor,
 * so it is edge-cached; a failure is never cached (see the note in
 * search-all.ts).
 */
export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  const name =
    typeof req.query.name === "string" ? req.query.name.trim() : "";
  if (!name || name.length > 200) {
    res.status(400).json({ error: "Missing or invalid author name" });
    return;
  }

  try {
    const profile = await getAuthorProfile(name);
    if (!profile) {
      // Short TTL on a miss: the author may publish their first post later.
      res.setHeader(
        "Cache-Control",
        "public, s-maxage=3600, stale-while-revalidate=86400"
      );
      res.status(404).json({ error: "Author not found" });
      return;
    }

    res.setHeader(
      "Cache-Control",
      "public, s-maxage=86400, stale-while-revalidate=604800"
    );
    res.status(200).json(profile);
  } catch (e) {
    console.error("/api/author-profile failed", e);
    res.setHeader("Cache-Control", "no-store");
    res.status(500).json({ error: "Failed to load author profile" });
  }
}
