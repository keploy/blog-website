import { blogRedirects } from "../config/blog-redirects";
import { slugRedirects } from "../config/redirect";
import vercelConfig from "../vercel.json";

// WordPress post bodies carry hand-typed internal links that 404 or hop
// through a redirect (trailing slashes, doubled slashes, scheme-less
// "keploy.io/..." hrefs, ChatGPT utm tags, renamed slugs). Search Console
// flags every one of them, and they can only be fixed post by post in WP, so
// they are rewritten to the final URL at render time. Only keploy.io links
// (and the old community/blog/docs hosts that redirect into it) are touched.

const BLOG_PREFIX = "/blog";
const KEPLOY_HOSTS = new Set(["keploy.io", "www.keploy.io"]);
const MAX_REDIRECT_HOPS = 5;

// Old hosts that redirect into keploy.io, dropping the query string:
// community.keploy.io/<slug> -> /blog/community/<slug>,
// blog.keploy.io/<slug> -> /blog/technology/<slug>,
// docs.keploy.io/x -> /docs/x (docs.keploy.io/docs/x keeps its /docs).
const OLD_HOST_PREFIX: Record<string, string> = {
  "community.keploy.io": `${BLOG_PREFIX}/community`,
  "blog.keploy.io": `${BLOG_PREFIX}/technology`,
  "docs.keploy.io": "",
};

// Hosts that only redirect http to https.
const HTTPS_ONLY_HOSTS = new Set(["app.keploy.io", "beta.keploy.io"]);

// Landing pages that redirect into the blog (landing next.config.js).
const LANDING_TO_BLOG: Record<string, string> = {
  "/what-is-integration-testing": `${BLOG_PREFIX}/community/integration-testing-a-comprehensive-guide`,
};

// Exact-path redirects keyed by full /blog path. First writer wins, matching
// the order they apply in production: vercel.json, next.config, then the
// per-slug redirects resolved inside getStaticProps.
const renamedPaths: Map<string, string> = (() => {
  const map = new Map<string, string>();
  const add = (from: string, to: string) => {
    if (/[:(*]/.test(from) || !to.startsWith(`${BLOG_PREFIX}/`)) return;
    if (!map.has(from)) map.set(from, to);
  };
  for (const r of vercelConfig.redirects ?? []) {
    if (r.source.startsWith(`${BLOG_PREFIX}/`)) add(r.source, r.destination);
  }
  for (const r of blogRedirects) {
    add(`${BLOG_PREFIX}${r.source}`, `${BLOG_PREFIX}${r.destination}`);
  }
  for (const [from, to] of Object.entries(slugRedirects)) {
    for (const category of ["community", "technology"]) {
      add(`${BLOG_PREFIX}/${category}/${from}`, `${BLOG_PREFIX}/${category}/${to}`);
    }
  }
  return map;
})();

function resolveRenamedPath(path: string): string {
  let current = path;
  for (let i = 0; i < MAX_REDIRECT_HOPS; i++) {
    const next = renamedPaths.get(current);
    if (!next || next === current) break;
    current = next;
  }
  return current;
}

export function normalizeKeployHref(href: string): string {
  const hadEncodedAmp = /&(?:amp|#0*38);/.test(href);
  let candidate = (hadEncodedAmp ? href.replace(/&(?:amp|#0*38);/g, "&") : href).trim();

  // href="keploy.io/slack" resolves relative to the post URL and 404s.
  const knownHost = /^(?:www\.|community\.|blog\.|docs\.)?keploy\.io(?=$|[/?#:])/i;
  const protocolRelative = candidate.startsWith("//") && knownHost.test(candidate.slice(2));
  const schemeless = protocolRelative || knownHost.test(candidate);
  if (protocolRelative) candidate = `https:${candidate}`;
  else if (schemeless) candidate = `https://${candidate}`;
  if (!/^https?:\/\//i.test(candidate)) return href;

  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return href;
  }
  const before = url.toString();

  if (HTTPS_ONLY_HOSTS.has(url.hostname)) {
    if (url.protocol === "https:") return href;
    url.protocol = "https:";
    const upgraded = url.toString();
    return hadEncodedAmp ? upgraded.replace(/&/g, "&amp;") : upgraded;
  }

  const oldHostPrefix = OLD_HOST_PREFIX[url.hostname];
  if (oldHostPrefix !== undefined) {
    if (oldHostPrefix) {
      url.pathname = `${oldHostPrefix}${url.pathname === "/" ? "" : url.pathname}`;
    } else if (!url.pathname.startsWith("/docs")) {
      url.pathname = `/docs${url.pathname}`;
    }
    url.search = "";
  } else if (!KEPLOY_HOSTS.has(url.hostname)) {
    return href;
  }
  url.protocol = "https:";
  url.hostname = "keploy.io";
  url.port = "";

  if (LANDING_TO_BLOG[url.pathname.replace(/\/+$/, "")]) {
    url.pathname = LANDING_TO_BLOG[url.pathname.replace(/\/+$/, "")];
  }

  // keploy.io/docs/x 302s to /docs/x/ on S3.
  if (url.pathname === "/docs" || url.pathname.startsWith("/docs/")) {
    const last = url.pathname.split("/").pop() ?? "";
    if (!url.pathname.endsWith("/") && !last.includes(".")) url.pathname += "/";
  }

  const path = url.pathname;
  if (path === BLOG_PREFIX || path.startsWith(`${BLOG_PREFIX}/`)) {
    const cleaned = path.replace(/\/{2,}/g, "/").replace(/[/:*)\]]+$/, "");
    url.pathname = resolveRenamedPath(cleaned || BLOG_PREFIX);
  }

  if (url.searchParams.get("utm_source") === "chatgpt.com") {
    url.searchParams.delete("utm_source");
  }
  // LinkedIn's share tracking, copied along with the link.
  if (url.searchParams.has("trk")) url.searchParams.delete("trk");

  const after = url.toString();
  if (after === before && !schemeless) return href;
  return hadEncodedAmp ? after.replace(/&/g, "&amp;") : after;
}

// Rewrites the href of every <a> tag in a post body. Same `[^>]*` tag match as
// the external-link pass in post-body.tsx; `\s` before href skips data-href.
export function normalizeContentLinks(html: string): string {
  if (!html) return html;
  return html.replace(/<a\b[^>]*>/gi, (tag) =>
    tag.replace(
      /(\shref\s*=\s*)(?:"([^"]*)"|'([^']*)')/i,
      (match, prefix: string, dq?: string, sq?: string) => {
        const value = dq ?? sq ?? "";
        const next = normalizeKeployHref(value);
        if (next === value) return match;
        const quote = dq !== undefined ? '"' : "'";
        return `${prefix}${quote}${next}${quote}`;
      }
    )
  );
}
