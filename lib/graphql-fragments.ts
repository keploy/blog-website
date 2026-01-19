// Fragment library for WPGraphQL queries
// Reusable field definitions to keep queries DRY and consistent.
//
// Leaf fragments contain no other fragment spreads. Composite fragments only
// spread leaf fragments; their definitions are kept separate so queries can
// assemble the exact fragment list they need without duplicating definitions.

export const AUTHOR_FIELDS_FRAGMENT = `
  fragment AuthorFields on User {
    name
    firstName
    lastName
    avatar {
      url
    }
  }
`;

export const FEATURED_IMAGE_FRAGMENT = `
  fragment FeaturedImageFields on Post {
    featuredImage {
      node {
        sourceUrl
      }
    }
  }
`;

export const CATEGORY_FIELDS_FRAGMENT = `
  fragment CategoryFields on Post {
    categories {
      edges {
        node {
          name
        }
      }
    }
  }
`;

export const TAG_FIELDS_FRAGMENT = `
  fragment TagFields on Post {
    tags {
      edges {
        node {
          name
        }
      }
    }
  }
`;

export const SEO_FIELDS_FRAGMENT = `
  fragment SEOFields on Post {
    seo {
      metaDesc
      title
    }
  }
`;

export const PAGINATION_INFO_FRAGMENT = `
  fragment PaginationInfo on WPPageInfo {
    hasNextPage
    endCursor
  }
`;

export const POST_PREVIEW_FRAGMENT = `
  fragment PostPreviewFields on Post {
    title
    excerpt
    slug
    date
    postId
    ppmaAuthorName
    ...FeaturedImageFields
    author {
      node {
        ...AuthorFields
      }
    }
    ...CategoryFields
    ...SEOFields
  }
`;

// Deliberately omits the raw WordPress `author` field: on post pages
// PublishPress Multiple Authors (ppmaAuthorName) is the authoritative display
// author. Also omits `content` so post listings/recommendations stay light;
// the single-post query selects `content` inline.
export const FULL_POST_FRAGMENT = `
  fragment FullPostFields on Post {
    title
    excerpt
    slug
    date
    modified
    modifiedGmt
    ppmaAuthorName
    ppmaAuthorImage
    ...FeaturedImageFields
    ...CategoryFields
    ...TagFields
    ...SEOFields
  }
`;

// Complete fragment sets for composite fragments. Listing the leaf fragments
// beside the composite keeps each query's document self-contained and lets
// buildGraphQLQuery de-duplicate shared fragments.
export const POST_PREVIEW_FRAGMENTS = [
  AUTHOR_FIELDS_FRAGMENT,
  FEATURED_IMAGE_FRAGMENT,
  CATEGORY_FIELDS_FRAGMENT,
  SEO_FIELDS_FRAGMENT,
  POST_PREVIEW_FRAGMENT,
];

export const FULL_POST_FRAGMENTS = [
  FEATURED_IMAGE_FRAGMENT,
  CATEGORY_FIELDS_FRAGMENT,
  TAG_FIELDS_FRAGMENT,
  SEO_FIELDS_FRAGMENT,
  FULL_POST_FRAGMENT,
];

/**
 * Join fragment definitions and an operation into one GraphQL document,
 * removing duplicate fragment definitions by fragment name.
 */
export function buildGraphQLQuery(
  fragments: string[],
  operation: string
): string {
  const seen = new Set<string>();
  const unique: string[] = [];

  for (let i = 0; i < fragments.length; i++) {
    const fragment = fragments[i].trim();
    const nameMatch = fragment.match(/fragment\s+([_A-Za-z][_0-9A-Za-z]*)/);
    const key = nameMatch ? nameMatch[1] : fragment;

    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(fragment);
  }

  return `${unique.join("\n\n")}\n\n${operation.trim()}`;
}
