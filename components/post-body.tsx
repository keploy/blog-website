import { useState, useEffect, useRef, Fragment, useMemo, ReactNode } from "react";
import TOC from "./TableContents";
import StickyShare from "./StickyShare";
import { IoCopyOutline, IoCheckmarkOutline } from "react-icons/io5";
import styles from "./post-body.module.css";
import dynamic from "next/dynamic";
import { sanitizeStringForURL } from "../utils/sanitizeStringForUrl";
import { Post } from "../types/post";
import { getInlinePromosForSlug } from "../config/inline-promos";
import { getGatedReportConfig } from "../config/gated-reports";
import KeywordTooltipLayer from "./KeywordTooltipLayer";
import { getTooltipsForSlug } from "../config/keyword-tooltips";
import type { ContentModalConfig } from "../config/content-modals";
import { injectInlineMarkers } from "../lib/content-modals";
import { normalizeContentLinks } from "../lib/normalize-content-links";
import { replaceYouTubeEmbeds, type PostVideo } from "../lib/youtube";

/* ── Heavy components: lazy-loaded to reduce initial JS bundle ── */
// SSR stays on, so modal copy is still in the HTML; the chunk only loads on posts that have modals.
const ContentModalLayer = dynamic(() => import("./ContentModalLayer"));
const InlinePromoCard = dynamic(() => import("./InlinePromoCard"), {
  loading: () => <div className="my-8 w-full min-h-[300px]" />,
});
const CodeMirror = dynamic(() => import("@uiw/react-codemirror"), {
  ssr: false,
  loading: () => <div className="bg-[#1e1e2e] rounded-lg p-4 mb-6 min-h-[60px]" />,
});

const AuthorCard = dynamic(() => import("./AuthorCard"), {
  ssr: false,
});
const BlogSidebar = dynamic(() => import("./BlogSidebar"), {
  ssr: false,
});
const JsonDiffViewer = dynamic(() => import("./json-diff-viewer"), {
  ssr: false,
});
const GatedReport = dynamic(() => import("./GatedReport"), { ssr: false });
/* Language extensions and theme are static imports within PostBody, but
   PostBody itself is dynamically imported (next/dynamic) in page files.
   This means these are code-split into the PostBody chunk, not the main bundle. */
import { javascript } from "@codemirror/lang-javascript";
import { markdown } from "@codemirror/lang-markdown";
import { python } from "@codemirror/lang-python";
import { go } from "@codemirror/lang-go";
import { dracula } from "@uiw/codemirror-theme-dracula";

export default function PostBody({
  content,
  authorName,
  authorImageUrl,
  authorDescription,
  ReviewAuthorDetails,
  slug,
  categories,
  contentModals,
  videos,
}: {
  content: Post["content"];
  authorName: Post["ppmaAuthorName"];
  authorImageUrl: string;
  authorDescription: string;
  ReviewAuthorDetails: { edges: { node: { name: string; avatar: { url: string }; description: string } }[] };
  slug: string | string[] | undefined;
  categories?: Post["categories"];
  /** Resolved in getStaticProps so modal copy never ships in the client bundle. */
  contentModals?: ContentModalConfig[];
  /** Resolved in getStaticProps (lib/youtube getPostVideos). */
  videos?: PostVideo[];
}) {
  const [tocItems, setTocItems] = useState([]);
  const [copySuccessList, setCopySuccessList] = useState([]);
  const [headingCopySuccessList, setHeadingCopySuccessList] = useState([]);
  const [isSmallScreen, setIsSmallScreen] = useState(false);
  const [isList, setIsList] = useState(false);
  const desktopAsideRef = useRef<HTMLElement | null>(null);

  // Measure the sticky desktop sidebar height dynamically (BlogSidebar loads
  // client-side and its ad image / form states can change height) so the
  // aside can bottom-anchor when taller than the viewport instead of clipping
  // the newsletter form below the fold.
  useEffect(() => {
    const el = desktopAsideRef.current;
    if (!el) return;
    const syncSidebarHeight = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      if (h > 0) {
        el.style.setProperty("--sidebar-h", `${h}px`);
      }
    };
    syncSidebarHeight();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(syncSidebarHeight);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const [isUserEnteredURL, setIsUserEnteredURL] = useState(false);
  // Optional safety: handle malformed ReviewAuthorDetails gracefully
  const reviewer = ReviewAuthorDetails?.edges?.[0]?.node || null;
  const sameAuthor =
    reviewer &&
    authorName.split(" ")[0].toLowerCase() ===
    reviewer.name.split(" ")[0].toLowerCase();

  const blogSlug = typeof slug === "string" ? slug : Array.isArray(slug) ? slug[0] : null;
  const tooltipConfigs = useMemo(
    () => (blogSlug ? getTooltipsForSlug(blogSlug) : []),
    [blogSlug]
  );
  const contentModalConfigs = useMemo(() => contentModals ?? [], [contentModals]);

  useEffect(() => {
    const checkScreenSize = () => {
      setIsSmallScreen(window.innerWidth < 1024);
    };

    checkScreenSize(); // Initial screen size check
    window.addEventListener("resize", checkScreenSize);

    return () => {
      window.removeEventListener("resize", checkScreenSize);
    };
  }, []);

  // Content rewrites (strip WP chrome, harden external links, route body images
  // through next/image) run synchronously via useMemo so the transformed HTML is
  // present in SSR + first client render — doing this in an effect would emit the
  // raw <img src> first, then swap it post-hydration and double-fetch above-fold images.
  const replacedContent = useMemo(() => {
    if (!content) return "";

    let initialReplacedContent = content.replace(
      /<div class="post-toc-header">[\s\S]*?<\/div>/gm,
      ""
    );

    initialReplacedContent = initialReplacedContent.replace(
      /(<ul class="pp-multiple-authors-boxes-ul[\s\S]*?<\/ul>)/gm,
      '<div id="author-description-placeholder"></div>'
    );

    initialReplacedContent = initialReplacedContent.replace(
      /<h2 class="widget-title box-header-title">[\s\S]*?<\/h2>/gm,
      ""
    );

    // Strip ALL inline styles from heading tags so our CSS module styles apply
    initialReplacedContent = initialReplacedContent.replace(
      /<(h[1-6])\b([^>]*?)\s*style\s*=\s*(['"])[^'"]*\3([^>]*?)>/gi,
      '<$1$2$4>'
    );

    // Point keploy.io links at their final URL so posts don't link to 404s or redirects.
    initialReplacedContent = normalizeContentLinks(initialReplacedContent);

    // For each external link: inject target="_blank", harden rel with noopener/noreferrer,
    // and stamp data-external-link so the mobile click handler can identify injected links.
    // Links with a pre-existing target get rel hardened only (no data-external-link marker).
    initialReplacedContent = initialReplacedContent.replace(
      /<a\b([^>]*)>/gi,
      (match, attrs) => {
        // Use (^|\s) boundary to avoid false-matching data-href="..." attributes
        const hrefMatch = attrs.match(/(^|\s)href\s*=\s*["']([^"']*)["']/i);
        if (!hrefMatch) return match;
        const href = hrefMatch[2];
        const hrefLower = href.toLowerCase();

        // Only parse http(s) and protocol-relative URLs — avoids throwing on /path, #anchor, mailto: etc.
        const isKeploy = (() => {
          if (!hrefLower.startsWith('http://') && !hrefLower.startsWith('https://') && !href.startsWith('//')) return false;
          try {
            const normalized = href.startsWith('//') ? `https:${href}` : href;
            const { hostname } = new URL(normalized);
            return hostname === 'keploy.io' || hostname.endsWith('.keploy.io');
          } catch {
            return false;
          }
        })();

        const isInternal =
          (href.startsWith('/') && !href.startsWith('//')) ||
          href.startsWith('#') ||
          isKeploy ||
          hrefLower.startsWith('mailto:') ||
          hrefLower.startsWith('tel:');
        if (isInternal) return match;
        // Only process http(s) and protocol-relative URLs — skip ftp:, slack:, and other custom schemes
        if (!hrefLower.startsWith('http://') && !hrefLower.startsWith('https://') && !href.startsWith('//')) return match;

        // Merge noopener/noreferrer into rel, handling quoted and unquoted values without losing existing tokens.
        // Uses (^|\s) boundary to avoid false-matching data-rel="..." attributes.
        const withHardenedRel = (a: string): string => {
          if (!/(^|\s)rel\s*=/i.test(a)) return `${a} rel="noopener noreferrer"`;
          const merged = a.replace(
            /(^|\s)rel\s*=\s*(["'])([^"']*)\2/i,
            (_: string, space: string, q: string, val: string) => {
              const tokens = new Set(val.trim().split(/\s+/).filter(Boolean));
              tokens.add('noopener');
              tokens.add('noreferrer');
              return `${space}rel=${q}${Array.from(tokens).join(' ')}${q}`;
            }
          );
          if (merged !== a) return merged;
          // Unquoted rel fallback — preserve existing tokens (nofollow/ugc/sponsored) and merge
          const unquotedMatch = a.match(/(^|\s)rel\s*=\s*([^\s"'>]+)/i);
          const existing = unquotedMatch ? unquotedMatch[2].split(/\s+/).filter(Boolean) : [];
          const tokens = new Set([...existing, 'noopener', 'noreferrer']);
          return a.replace(/(^|\s)rel\s*=\s*[^\s"'>]+/i, (_: string, space: string) => `${space}rel="${Array.from(tokens).join(' ')}"`);
        };

        // Use (^|\s) to avoid false-positive on attributes like data-target="..."
        const hasTarget = /(^|\s)target\s*=/i.test(attrs);
        if (hasTarget) {
          // Pre-existing target — harden rel only, no data-external-link so mobile handler ignores it
          const hardened = withHardenedRel(attrs);
          return hardened !== attrs ? `<a${hardened}>` : match;
        }

        // No target — inject target, hardened rel, and mobile-handler marker
        return `<a${withHardenedRel(attrs)} target="_blank" data-external-link="true">`;
      }
    );

    // Body images: add lazy-load + async decode so below-the-fold images don't
    // block first paint. Deliberately NOT routed through /_next/image — that
    // would push every WP body image (~19k across the blog) through Vercel's
    // billed image-optimizer quota. They load directly from WordPress, exactly
    // as before this PR; this only defers off-screen ones. The above-the-fold
    // cover image (LCP) is handled separately in cover-image.tsx.
    initialReplacedContent = initialReplacedContent.replace(
      /<img\b([^>]*)>/gi,
      (match, attrs: string) => {
        // `[^>]*` stops at the first `>`, even one inside a quoted attribute
        // (e.g. alt="a > b" from a raw Custom HTML block), which truncates the
        // match mid-attribute. Detect that by consuming well-formed attributes
        // (name, name="...", name='...', name=bare) and bailing only if any
        // non-whitespace is left over — a leftover means a value was cut off.
        // (Counting raw quotes would wrongly bail on a legit apostrophe inside
        // a value, e.g. alt="Keploy's dashboard", dropping the optimization.)
        const leftover = attrs.replace(
          /\s+[^\s=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?/g,
          ""
        );
        if (leftover.trim() !== "") return match;

        // Strip a self-closing trailing slash so appends don't produce
        // "<img ... / loading=...>" (invalid markup).
        let nextAttrs = attrs.replace(/\s*\/\s*$/, "");

        if (!/(^|\s)loading\s*=/i.test(nextAttrs)) {
          nextAttrs += ' loading="lazy"';
        }
        if (!/(^|\s)decoding\s*=/i.test(nextAttrs)) {
          nextAttrs += ' decoding="async"';
        }

        return `<img${nextAttrs}>`;
      }
    );

    // Last, so the poster link skips the external-link rewrite above.
    initialReplacedContent = replaceYouTubeEmbeds(initialReplacedContent, videos || []);

    return initialReplacedContent;
  }, [content, videos]);

  // Click-to-load YouTube players: swap the poster link for the iframe on a plain click.
  useEffect(() => {
    const postBodyEl = document.getElementById("post-body-check");
    if (!postBodyEl) return;
    const handlePlay = (e: MouseEvent) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      const link = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a.blog-video__play[data-video-id]") : null;
      const videoId = link?.dataset.videoId;
      if (!link || !videoId || !/^[\w-]{11}$/.test(videoId)) return;
      e.preventDefault();
      const params = new URLSearchParams(link.dataset.videoParams || "");
      params.set("autoplay", "1");
      params.set("playsinline", "1");
      if (!params.has("rel")) params.set("rel", "0");
      const iframe = document.createElement("iframe");
      iframe.src = `https://www.youtube-nocookie.com/embed/${videoId}?${params}`;
      iframe.title = link.dataset.videoTitle || "YouTube video";
      iframe.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
      iframe.allowFullscreen = true;
      iframe.referrerPolicy = "strict-origin-when-cross-origin";
      link.replaceWith(iframe);
      iframe.focus({ preventScroll: true });
    };
    postBodyEl.addEventListener("click", handlePlay);
    return () => postBodyEl.removeEventListener("click", handlePlay);
  }, []);

  useEffect(() => {
    const postBodyEl = document.getElementById('post-body-check');
    if (!postBodyEl) return;

    const handleExternalLinkClick = (e: MouseEvent) => {
      const node = e.target;
      if (!(node instanceof Element)) return;
      const anchor = node.closest('a[data-external-link="true"]') as HTMLAnchorElement | null;
      if (!anchor) return;
      const href = anchor.getAttribute('href');
      if (!href) return;
      // On mobile, open in the same tab — opening a new tab on mobile means
      // pressing back closes the browser rather than returning to the blog
      if (window.innerWidth < 768) {
        e.preventDefault();
        window.location.href = href;
      }
    };

    postBodyEl.addEventListener('click', handleExternalLinkClick);
    return () => postBodyEl.removeEventListener('click', handleExternalLinkClick);
  }, []);

  useEffect(() => {
    const timeout = setTimeout(() => {
      const postBodyEl = document.getElementById('post-body-check');
      if (!postBodyEl) return;
      const headings = Array.from(postBodyEl.querySelectorAll("h1, h2, h3, h4"));

      // Force font-weight 700 on every heading — overrides any WP inline styles
      headings.forEach((heading: HTMLElement) => {
        heading.style.setProperty("font-weight", "700", "important");
      });

      const tocItems = headings.map((heading) => {
        const id = `${heading.textContent}`;
        heading.setAttribute("id", sanitizeStringForURL(id, true));

        return {
          id,
          title: heading.textContent,
          type: heading.tagName.toLowerCase(),
        };
      });

      const index = tocItems.findIndex((item) => item.title === "More Stories");
      if (index !== -1) {
        tocItems.splice(index + 1);
      }
      setTocItems(tocItems);
      setCopySuccessList(Array(tocItems.length).fill(false));
      setHeadingCopySuccessList(Array(tocItems.length).fill(false));
    }, 500);

    return () => clearTimeout(timeout);
  }, [content]);

  useEffect(() => {
    const timeout = setTimeout(() => {
      const hash = window.location.hash;
      if (hash) {
        const targetId = decodeURIComponent(hash.slice(1));
        const el = document.getElementById(targetId);
        if (el) {
          setIsUserEnteredURL(true);

          const yOffset = -80;
          const y = el.getBoundingClientRect().top + window.pageYOffset + yOffset;

          window.scrollTo({ top: y, behavior: "smooth" });
        }
      }
    }, 100);

    return () => clearTimeout(timeout);
  }, [tocItems]);

  useEffect(() => {
    const scrollObserverOptions = {
      root: null,
      rootMargin: "0px 0px -80% 0px",
      threshold: 0,
    };

    const scrollObserver = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        const id = entry.target.getAttribute("id");

        if (id) {
          window.history.replaceState(null, "", `#${id}`);
        }
      }
    }, scrollObserverOptions);

    if (!isUserEnteredURL) {
      tocItems.forEach(({ id }) => {
        const ele = document.getElementById(sanitizeStringForURL(id, true));
        if (ele) {
          scrollObserver.observe(ele);
        }
      });
      return () => scrollObserver.disconnect();
    }
  }, [tocItems]);

  const handleCopyClick = (code: string, index: number) => {
    navigator.clipboard
      .writeText(code)
      .then(() => {
        setCopySuccessList((prev) => { const u = [...prev]; u[index] = true; return u; });
        setTimeout(() => {
          setCopySuccessList((prev) => { const u = [...prev]; u[index] = false; return u; });
        }, 2000);
      })
      .catch(() => {
        setCopySuccessList((prev) => { const u = [...prev]; u[index] = false; return u; });
      });
  };

  const handleHeadingCopyClick = (id: string, index: number) => {
    const url = sanitizeStringForURL(id, true);
    const copyUrl = `${window.location.origin}${window.location.pathname}#${url}`;
    navigator.clipboard
      .writeText(copyUrl)
      .then(() => {
        const updatedList = [...headingCopySuccessList];
        updatedList[index] = true;
        setHeadingCopySuccessList(updatedList);
        setTimeout(() => {
          updatedList[index] = false;
          setHeadingCopySuccessList([...updatedList]);
        }, 2000);
      })
      .catch(() => {
        console.error("Failed to copy the URL.");
      });
  };



  type ParsedPart =
    | { type: "text"; node: ReactNode }
    | { type: "code"; index: number; cleanCode: string; language: string };

  // Expensive: HTML parsing, tooltip injection, promo/gated splitting \u2014 no copySuccessList dep

  const { parts: parsedParts, injectedModalIds } = useMemo((): { parts: ParsedPart[]; injectedModalIds: Set<string> } => {
    const safeContent = replacedContent || "";

    // One tag-aware pass for modal triggers and tooltips, run on every rendered HTML chunk.
    const inlineState = { modalIds: new Set<string>(), tooltipKeys: new Set<string>() };
    const injectedModalIds = inlineState.modalIds;
    const injectInline = (html: string): string =>
      injectInlineMarkers(html, contentModalConfigs, tooltipConfigs, inlineState);

    const inlinePromoConfigs = blogSlug ? getInlinePromosForSlug(blogSlug) : [];
    // Tracks which promoIds actually found their anchor somewhere in the post.
    // If a promoId's anchor text never matches (e.g. the CMS copy changed), it would
    // otherwise silently vanish from the page — appendMissedPromos below covers that case.
    const promoIdInjected = new Set<string>();
    const buildPromoSplitRegex = (afterText: string): RegExp => {
      const escaped = afterText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`(${escaped}[\\s\\S]*?<\\/(?:p|blockquote|li|div|h[1-6])>)`, "i");
    };
    const applyPromos = (html: string, key: number | string, fromIndex: number, isContinuation = false): ReactNode => {
      if (!html.trim()) return null;
      const contentClass = isContinuation ? `${styles.content} ${styles.contentAfterPromo}` : styles.content;
      for (let i = fromIndex; i < inlinePromoConfigs.length; i++) {
        const config = inlinePromoConfigs[i];
        const splitRegex = buildPromoSplitRegex(config.afterText);
        const parts = html.split(splitRegex);
        if (parts.length > 1) {
          promoIdInjected.add(config.promoId);
          const beforeAndBlock = injectInline(parts[0] + (parts[1] || ""));
          const after = parts.slice(2).join("");
          return (
            <Fragment key={key}>
              <div
                className={contentClass}
                dangerouslySetInnerHTML={{ __html: beforeAndBlock }}
                suppressHydrationWarning
              />
              <InlinePromoCard promoId={config.promoId} />
              {applyPromos(after, `${key}-r`, i + 1, true)}
            </Fragment>
          );
        }
      }
      return (
        <div
          key={key}
          className={contentClass}
          dangerouslySetInnerHTML={{ __html: injectInline(html) }}
          suppressHydrationWarning
        />
      );
    };
    // If a configured promo's anchor never matched anywhere in the post, render it once
    // at the end instead of dropping it silently — a missing/changed anchor sentence
    // should degrade to "shows at the bottom", not "never shows at all".
    const appendMissedPromos = (parts: ParsedPart[]): ParsedPart[] => {
      const uniquePromoIds = Array.from(new Set(inlinePromoConfigs.map((c) => c.promoId)));
      const missed = uniquePromoIds.filter((id) => !promoIdInjected.has(id));
      if (!missed.length) return parts;
      return [
        ...parts,
        ...missed.map((promoId, i) => ({
          type: "text" as const,
          node: <InlinePromoCard key={`promo-fallback-${i}`} promoId={promoId} />,
        })),
      ];
    };

    const gatedConfig = blogSlug ? getGatedReportConfig(blogSlug) : null;
    let gatedInjected = false;
    const gatedRegex = (() => {
      if (!gatedConfig) return null;
      if (gatedConfig.afterText) {
        const esc = gatedConfig.afterText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        return new RegExp(`(${esc}[\\s\\S]*?<\\/(?:p|li|ul|ol|blockquote|div|h[1-6])>)`, "i");
      }
      if (gatedConfig.afterHeading) {
        const esc = gatedConfig.afterHeading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        return new RegExp(`<h[1-6][^>]*>[\\s\\S]*?${esc}[\\s\\S]*?<\\/h[1-6]>`, "i");
      }
      return null;
    })();

    // processHtmlPart: gated report injection layer on top of applyPromos
    const processHtmlPart = (html: string, key: number, promoFromIndex: number, isContinuation = false): ReactNode => {
      if (gatedConfig && gatedRegex && !gatedInjected) {
        const match = gatedRegex.exec(html);
        if (match) {
          gatedInjected = true;
          const splitAt = match.index + match[0].length;
          return (
            <Fragment key={key}>
              {applyPromos(html.slice(0, splitAt), `${key}-b`, promoFromIndex, isContinuation)}
              <GatedReport config={gatedConfig} />
              {applyPromos(html.slice(splitAt), `${key}-a`, promoFromIndex, true)}
            </Fragment>
          );
        }
      }
      return applyPromos(html, key, promoFromIndex, isContinuation);
    };

    const codeBlocks = safeContent.match(/<pre[\s\S]*?<\/pre>/gm);

    if (!codeBlocks) {
      return { parts: appendMissedPromos([{ type: "text", node: processHtmlPart(safeContent, 0, 0) }]), injectedModalIds };
    }

    const decodeHtmlEntities = (str: string): string => {
      if (typeof document !== "undefined") {
        const textarea = document.createElement("textarea");
        textarea.innerHTML = str;
        return textarea.value;
      }
      return str
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#039;/g, "'")
        .replace(/&#39;/g, "'")
        .replace(/&nbsp;/g, "\u00A0");
    };

    const knownLanguages = [
      "go", "javascript", "js", "typescript", "ts",
      "python", "bash", "sh", "java", "rust", "cpp",
      "c", "yaml", "json", "markdown", "sql", "html", "css",
    ];

    let nextIsContinuation = false;

    const mappedParts = safeContent
      .split(/(<pre[\s\S]*?<\/pre>)/gm)
      .map((part, index): ParsedPart => {
        if (/<pre[\s\S]*?<\/pre>/.test(part)) {
          const codeMatch = part.match(/<code[\s\S]*?>([\s\S]*?)<\/code>/);
          const code = codeMatch ? decodeHtmlEntities(codeMatch[1]) : "";

          const langFromClass =
            codeMatch && codeMatch[0].includes("language-")
              ? codeMatch[0].split("language-")[1].split('"')[0]
              : "";

          // 2. If no class, check if the first line is a known language keyword (WP pattern)
          const firstLine = code.trimStart().split("\n")[0].trim().toLowerCase();
          const langFromFirstLine = knownLanguages.includes(firstLine) ? firstLine : "";
          const language = langFromClass || langFromFirstLine || "bash";

          const cleanCode =
            langFromFirstLine && !langFromClass
              ? code.trimStart().slice(firstLine.length + 1)
              : langFromClass && code.trimStart().startsWith(langFromClass + "\n")
                ? code.trimStart().slice(langFromClass.length + 1)
                : code;

          return { type: "code", index, cleanCode, language };
        }
        const isContinuation = nextIsContinuation;
        // Only set if the promo lands at the tail of this chunk (no remaining content
        // after the match) — if there is content after, applyPromos handles it recursively
        // within the same chunk and the next chunk is not a continuation.
        nextIsContinuation = inlinePromoConfigs.some(config => {
          const splitRegex = buildPromoSplitRegex(config.afterText);
          const parts = part.split(splitRegex);
          return parts.length > 1 && !parts.slice(2).join("").trim();
        });
        return { type: "text", node: processHtmlPart(part, index, 0, isContinuation) };
      });

    return { parts: appendMissedPromos(mappedParts), injectedModalIds };
  }, [replacedContent, blogSlug, tooltipConfigs, contentModalConfigs]);

  // Only modals whose anchor was found get rendered: hidden copy with no way to open it would read as cloaking.
  const renderedModals = useMemo(
    () => contentModalConfigs.filter((m) => injectedModalIds.has(m.id)),
    [contentModalConfigs, injectedModalIds]
  );

  // A modal whose anchor is not found disappears silently (WP copy edit, slug rename,
  // unclosed tag). Surface it in dev; scripts/validate-content-modals.ts guards CI.
  useEffect(() => {
    if (process.env.NODE_ENV === "production") return;
    const missing = contentModalConfigs.filter((m) => !injectedModalIds.has(m.id)).map((m) => m.id);
    if (missing.length) console.warn("[content-modals] anchor not found:", missing);
  }, [contentModalConfigs, injectedModalIds]);

  // Cheap: renders code blocks with current copy state \u2014 no HTML parsing
  const renderedContent = useMemo(() => {
    const getLanguageExtension = (lang: string) => {
      switch (lang) {
        case "javascript": case "js": return javascript();
        case "python": return python();
        case "markdown": return markdown();
        case "go": return go();
        default: return javascript();
      }
    };
    return parsedParts.map((part) => {
      if (part.type === "text") return part.node;
      const { index, cleanCode, language } = part;
      return (
        <div key={index} data-testid="code-block" className="rounded-lg overflow-hidden mb-6 border border-[#313244] shadow-md">
          <div className="flex items-center justify-between px-4 py-2 bg-[#181825] border-b border-[#313244]">
            <span className="text-xs font-mono text-[#6c7086] uppercase tracking-widest select-none">
              {language}
            </span>
            <button
              data-testid="copy-button"
              onClick={() => handleCopyClick(cleanCode, index)}
              className="flex items-center gap-1 text-xs text-[#cdd6f4] bg-[#313244] hover:bg-[#45475a] px-2 py-1 rounded transition-colors duration-150"
            >
              {copySuccessList[index] ? (
                <><IoCheckmarkOutline /> <span>Copied!</span></>
              ) : (
                <><IoCopyOutline /> <span>Copy</span></>
              )}
            </button>
          </div>
          <CodeMirror
            value={cleanCode}
            extensions={[getLanguageExtension(language)]}
            theme={dracula}
            basicSetup={{ lineNumbers: false, highlightActiveLine: true, tabSize: 4 }}
            editable={false}
            readOnly={true}
            indentWithTab={true}
          />
        </div>
      );
    });
  }, [parsedParts, copySuccessList]);

  const oldJson = {
    name: "John",
    age: 25,
    location: "New York",
    hobbies: ["Reading", "Cycling", "Hiking"],
  };

  const newJson = {
    name: "John",
    age: 26,
    location: "San Francisco",
    hobbies: ["Reading", "Traveling"],
    job: "Software Developer",
  };

  return (
    <div className="w-full">
      {/* ── TOC: collapsible dropdown on screens < 1440px ── */}
      <div data-testid="mobile-toc" className="min-[1440px]:hidden mb-6">
        <div className="xl:grid xl:grid-cols-[minmax(0,780px)_284px] xl:justify-center">
          <TOC headings={tocItems} isList={isList} setIsList={setIsList} />
        </div>
      </div>

      {/* ── Main layout: 3-col ≥1440px, 2-col (article + sidebar) 1280–1439px, single column <1280px ── */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,780px)_284px] xl:justify-center min-[1440px]:grid-cols-[minmax(200px,1fr)_minmax(0,780px)_minmax(200px,1fr)] gap-0">
        {/* Left — TOC (wide desktop only, ≥1440px) */}
        <div
          data-testid="desktop-toc"
          className={`hidden min-[1440px]:flex justify-end pr-6 ${isList ? "" : "sticky self-start"}`}
          style={isList ? undefined : { top: "calc(var(--announcement-h, 0px) + 6rem)" }}
        >
          <TOC headings={tocItems} isList={isList} setIsList={setIsList} />
        </div>

        {/* Center — Article content (900px max, matching PostHeader) */}
        <div data-testid="post-content" className="max-w-[780px] w-full mx-auto px-4 sm:px-6 min-w-0" id="post-body-check">
          {/* Share bar that follows the reader in the single-column layout,
              where the right sidebar is below the article. */}
          <StickyShare />
          {slug === "how-to-compare-two-json-files" && <JsonDiffViewer />}
          <div className="post-content-wrapper">{renderedContent}</div>
          <hr className="border-gray-300 mt-10 mb-10" />

          {/* Author card — Writer */}
          <div className="mb-8">
            <AuthorCard
              name={authorName}
              imageUrl={authorImageUrl}
              description={authorDescription}
              role="Writer"
            />
          </div>

          {/* Author card — Reviewer */}
          {reviewer && !sameAuthor && (
            <div className="mb-8">
              <AuthorCard
                name={reviewer.name}
                imageUrl={reviewer.avatar.url}
                description={reviewer.description}
                role="Reviewer"
              />
            </div>
          )}
        </div>

        {/* Right — Sidebar (desktop ≥1280px). Stays sticky so Share and the ad
            CTA stay pinned on tall screens, and bottom-anchors when taller than
            the viewport so the newsletter form remains pinned and fully visible
            on short laptop viewports. */}
        <aside
          ref={desktopAsideRef}
          data-testid="desktop-sidebar-aside"
          className="hidden xl:flex pl-6 sticky self-start justify-start"
          style={{
            top: "min(calc(var(--announcement-h, 0px) + 6rem), calc(100vh - var(--sidebar-h, 0px) - 1rem))",
          }}
        >
          <BlogSidebar placement="desktop" />
        </aside>
      </div>

      {/* ── Sidebar for screens < 1280px (tablets & mobile) ── */}
      <div className="xl:hidden flex justify-center mt-8 px-4">
        <BlogSidebar placement="inline" />
      </div>
      <KeywordTooltipLayer tooltips={tooltipConfigs} />
      {renderedModals.length > 0 && <ContentModalLayer modals={renderedModals} />}
    </div>
  );
}
