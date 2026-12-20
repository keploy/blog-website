/**
 * Shape the "Most Popular" sidebar list.
 *
 * WordPress exposes no view/engagement count, so the sidebar is fed recent
 * posts for the post's category (see getPopularPosts in lib/api) and this
 * helper turns those raw WPGraphQL nodes into the compact items the sidebar
 * renders: deduped, excluding the post currently being read, capped, with a
 * tag (or category) label and a safe optional thumbnail.
 */

export interface PopularPostInput {
  slug?: string | null;
  title?: string | null;
  featuredImage?: { node?: { sourceUrl?: string | null } | null } | null;
  tags?: { edges?: { node?: { name?: string | null } | null }[] | null } | null;
  categories?: { edges?: { node?: { name?: string | null } | null }[] | null } | null;
}

export interface PopularPostItem {
  slug: string;
  /** May contain WordPress HTML entities; rendered like other post titles. */
  title: string;
  href: string;
  imageUrl?: string;
  /** First tag name, falling back to the first category; omitted when neither exists. */
  label?: string;
}

const DEFAULT_LIMIT = 4;

const firstEdgeName = (
  connection?: { edges?: { node?: { name?: string | null } | null }[] | null } | null
): string | undefined => {
  const name = connection?.edges?.[0]?.node?.name?.trim();
  return name || undefined;
};

export function pickPopularPosts(
  nodes: PopularPostInput[] | null | undefined,
  {
    category,
    excludeSlug,
    limit = DEFAULT_LIMIT,
  }: { category: string; excludeSlug?: string | null; limit?: number }
): PopularPostItem[] {
  if (!nodes?.length) return [];

  const basePath = `/${category.toLowerCase()}`;
  const seen = new Set<string>();
  const items: PopularPostItem[] = [];

  for (const node of nodes) {
    if (items.length >= limit) break;
    const slug = node?.slug?.trim();
    const title = node?.title?.trim();
    if (!slug || !title) continue;
    if (slug === excludeSlug || seen.has(slug)) continue;
    seen.add(slug);

    const imageUrl = node.featuredImage?.node?.sourceUrl?.trim() || undefined;
    const label = firstEdgeName(node.tags) ?? firstEdgeName(node.categories);

    items.push({
      slug,
      title,
      href: `${basePath}/${slug}`,
      ...(imageUrl ? { imageUrl } : {}),
      ...(label ? { label } : {}),
    });
  }

  return items;
}
