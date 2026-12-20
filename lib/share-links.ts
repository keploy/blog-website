export type ShareLinks = {
  /** Canonical URL of the current page, without query string or fragment. */
  pageUrl: string;
  x: string;
  facebook: string;
  linkedin: string;
};

/**
 * Build the share targets for a blog page.
 *
 * `asPath` may carry a query string (utm params, preview flags) or a TOC
 * anchor; neither belongs in a shared URL, so both are stripped. `basePath`
 * is Next's configured prefix ("/blog" in production).
 */
export function buildShareLinks(asPath: string, basePath = ""): ShareLinks {
  const cleanPath = asPath.split(/[?#]/)[0];
  const pageUrl = `https://keploy.io${basePath}${cleanPath}`;
  const encodedUrl = encodeURIComponent(pageUrl);

  return {
    pageUrl,
    x: `https://twitter.com/share?url=${encodedUrl}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`,
    linkedin: `https://www.linkedin.com/shareArticle?url=${encodedUrl}`,
  };
}
