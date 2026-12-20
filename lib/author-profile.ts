import { extractAuthorBox } from "./author-box";
import { decodeEntities } from "../utils/seo";

/**
 * The data a blog-card author hover popup needs. Built from ONE post node:
 * the PublishPress author box in the post content supplies the bio/avatar,
 * `ppmaAuthorImage` is the display author's avatar.
 */
export interface AuthorProfile {
  name: string;
  avatarUrl: string;
  bio: string;
}

/** The subset of a GraphQL post node this normaliser reads. */
export interface AuthorProfileSource {
  ppmaAuthorName?: string | null;
  ppmaAuthorImage?: string | null;
  content?: string | null;
}

/**
 * Map a WordPress post node to an author-profile payload.
 *
 * The native WP `author` field is deliberately not used: it is often the
 * system account that published the post, while `ppmaAuthorName` is the
 * display author shown on the card (see the note in lib/api.ts). The bio is
 * stripped of inline markup and decoded for plain-text rendering.
 */
export function buildAuthorProfile(
  authorName: string,
  node?: AuthorProfileSource | null,
): AuthorProfile {
  const meta = extractAuthorBox(node?.content || undefined);

  return {
    name: (node?.ppmaAuthorName || authorName || "").trim(),
    avatarUrl: (node?.ppmaAuthorImage || meta.avatarUrl || "").trim(),
    bio: meta.bio ? decodeEntities(meta.bio) : "",
  };
}
