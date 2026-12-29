import { sanitizeAuthorSlug } from "./sanitizeAuthorSlug";

/**
 * The name in a post byline that an /authors/<slug> page stands for, or null.
 * A co-written post ("A, B") belongs on A's page, B's page and the combined
 * "a-b" page the post schema links to.
 */
export function bylineNameForSlug(byline: unknown, slug: string): string | null {
  if (typeof byline !== "string" || !slug) return null;
  const names = [byline, ...byline.split(",")].map((name) => name.trim());
  return names.find((name) => sanitizeAuthorSlug(name) === slug) ?? null;
}
