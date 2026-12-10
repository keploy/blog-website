/**
 * Render-time sanitizer for third-party embeds inside WordPress post HTML.
 *
 * WordPress posts can include raw <iframe>, <object>, or <embed> tags (e.g.
 * YouTube or CodePen). Rendering a raw YouTube embed on page load sets YouTube
 * cookies before any user interaction or consent, while CSP-blocked embeds
 * like CodePen render as broken frames.
 *
 * sanitizePostEmbeds() runs a bounded fixed-point sanitization loop using
 * parse5 (WHATWG HTML5 parser and serializer) in a <div> fragment context over
 * BOTH scriptingEnabled: true and scriptingEnabled: false synchronously before
 * SSR/hydration so initial HTML contains ZERO <iframe>, <object>, or <embed>
 * tags across JS-enabled and JS-disabled browsers, <template> fragments,
 * <noscript> blocks, and <svg>/<math> foreign-content integration points, and
 * is guaranteed idempotent:
 *   - YouTube embeds become a click-to-play preview card whose Play button
 *     mounts a youtube-nocookie.com iframe ONLY on user click, paired with a
 *     plain "Watch on YouTube" fallback link.
 *   - Other http(s) third-party embeds become a safe external link.
 *   - Unsafe (javascript:/data:/vbscript:) or malformed embeds are stripped.
 */

import {
  defaultTreeAdapter,
  html as parse5Html,
  parseFragment,
  serialize,
  type DefaultTreeAdapterMap,
} from "parse5";

type Node = DefaultTreeAdapterMap["node"];
type ParentNode = DefaultTreeAdapterMap["parentNode"];
type Element = DefaultTreeAdapterMap["element"];
type Template = DefaultTreeAdapterMap["template"];
type TextNode = DefaultTreeAdapterMap["textNode"];

const HTML_NS = parse5Html.NS.HTML;
const MAX_SANITIZE_PASSES = 6;
const EMBED_TAG_NAMES = new Set(["iframe", "object", "embed"]);
const EMBED_TAG_HINT_RE = /<(?:iframe|object|embed)\b/i;

function createDivContext(): Element {
  return defaultTreeAdapter.createElement("div", HTML_NS, []);
}

function parseDivFragment(
  markup: string,
  scriptingEnabled: boolean,
): DefaultTreeAdapterMap["documentFragment"] {
  return parseFragment(createDivContext(), markup, { scriptingEnabled });
}

function isHtmlEmbedElement(node: Element): boolean {
  return node.namespaceURI === HTML_NS && EMBED_TAG_NAMES.has(node.tagName);
}

const YOUTUBE_VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtu.be",
  "www.youtu.be",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);

const YOUTU_BE_HOSTS = new Set(["youtu.be", "www.youtu.be"]);

// YouTube playlist embeds use /embed/videoseries?list=... — "videoseries" is
// 11 ASCII letters, so reject it explicitly instead of treating it as a video ID.
const RESERVED_YOUTUBE_SEGMENTS = new Set(["videoseries"]);

export interface YouTubeEmbedInfo {
  videoId: string;
  startSeconds?: string;
}

export function isValidYouTubeVideoId(id: string): boolean {
  return typeof id === "string" && YOUTUBE_VIDEO_ID_RE.test(id);
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function decodeHtmlAttrEntities(value: string): string {
  return value
    .replace(/&#0*38;|&#x0*26;|&amp;/gi, "&")
    .replace(/&quot;|&#0*34;|&#x0*22;/gi, '"')
    .replace(/&#0*39;|&#x0*27;|&apos;/gi, "'")
    .replace(/&lt;|&#0*60;|&#x0*3c;/gi, "<")
    .replace(/&gt;|&#0*62;|&#x0*3e;/gi, ">");
}

function parseStartSeconds(raw: string | null): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim().toLowerCase();
  if (/^\d+$/.test(trimmed)) {
    const secs = Number(trimmed);
    return Number.isSafeInteger(secs) && secs > 0 ? String(secs) : undefined;
  }
  const hms = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(trimmed);
  if (!hms || (!hms[1] && !hms[2] && !hms[3])) return undefined;
  const h = hms[1] ? Number(hms[1]) : 0;
  const m = hms[2] ? Number(hms[2]) : 0;
  const s = hms[3] ? Number(hms[3]) : 0;
  if (
    !Number.isSafeInteger(h) ||
    !Number.isSafeInteger(m) ||
    !Number.isSafeInteger(s)
  ) {
    return undefined;
  }
  const total = h * 3600 + m * 60 + s;
  return Number.isSafeInteger(total) && total > 0 ? String(total) : undefined;
}

function parseSafeHttpUrl(rawUrl: string, decodeEntities = true): URL | null {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  const decoded = (decodeEntities ? decodeHtmlAttrEntities(rawUrl) : rawUrl).trim();
  if (!decoded) return null;
  // Reject ASCII control characters (including tabs/newlines inside schemes)
  if (/[\u0000-\u001f\u007f]/.test(decoded)) return null;

  const normalized = decoded.startsWith("//") ? `https:${decoded}` : decoded;
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return null;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return null;
  }
  if (parsed.username || parsed.password) {
    return null;
  }
  return parsed;
}

export function sanitizeSafeHttpUrl(
  rawUrl: string,
  decodeEntities = true,
): string | null {
  const parsed = parseSafeHttpUrl(rawUrl, decodeEntities);
  return parsed ? parsed.toString() : null;
}

export function extractYouTubeEmbedInfo(
  rawUrl: string,
  decodeEntities = true,
): YouTubeEmbedInfo | null {
  const parsed = parseSafeHttpUrl(rawUrl, decodeEntities);
  if (!parsed) return null;

  const host = parsed.hostname.toLowerCase();
  if (!YOUTUBE_HOSTS.has(host)) return null;

  const segments = parsed.pathname.split("/").filter(Boolean);
  const firstSegment = segments[0] ? segments[0].toLowerCase() : "";
  let candidate: string | null = null;

  if (YOUTU_BE_HOSTS.has(host)) {
    if (segments.length === 1) {
      candidate = segments[0];
    }
  } else if (
    segments.length === 2 &&
    (firstSegment === "embed" ||
      firstSegment === "shorts" ||
      firstSegment === "live" ||
      firstSegment === "v")
  ) {
    candidate = segments[1];
  } else if (segments.length === 1 && firstSegment === "watch") {
    candidate = parsed.searchParams.get("v");
  }

  if (
    !candidate ||
    RESERVED_YOUTUBE_SEGMENTS.has(candidate.toLowerCase()) ||
    !isValidYouTubeVideoId(candidate)
  ) {
    return null;
  }

  const startSeconds =
    parseStartSeconds(parsed.searchParams.get("start")) ??
    parseStartSeconds(parsed.searchParams.get("t"));

  return startSeconds ? { videoId: candidate, startSeconds } : { videoId: candidate };
}

export function buildYouTubeNoCookieEmbedUrl(
  videoId: string,
  startSeconds?: string | null,
): string | null {
  if (!isValidYouTubeVideoId(videoId)) return null;
  const start = parseStartSeconds(startSeconds ?? null);
  const query = start ? `autoplay=1&rel=0&start=${start}` : "autoplay=1&rel=0";
  return `https://www.youtube-nocookie.com/embed/${videoId}?${query}`;
}

export function buildYouTubeWatchUrl(videoId: string): string | null {
  if (!isValidYouTubeVideoId(videoId)) return null;
  return `https://www.youtube.com/watch?v=${videoId}`;
}

export function renderYouTubePlaceholder(
  videoId: string,
  options?: { title?: string; startSeconds?: string },
): string {
  const watchUrl = buildYouTubeWatchUrl(videoId);
  if (!watchUrl) return "";

  const cleanTitle = (options?.title || "").replace(/\s+/g, " ").trim();
  const start = parseStartSeconds(options?.startSeconds ?? null);
  const startAttr = start ? ` data-keploy-yt-start="${start}"` : "";
  const titleAttr = cleanTitle
    ? ` data-keploy-yt-title="${escapeHtml(cleanTitle)}"`
    : "";
  const ariaLabel = escapeHtml(
    cleanTitle ? `Play video: ${cleanTitle}` : "Play video",
  );
  const titleMarkup = cleanTitle
    ? `<span class="keploy-yt-embed-title">${escapeHtml(cleanTitle)}</span>`
    : "";

  // Uses phrasing elements (<span>, <button>, <a>, <svg>) so the markup stays
  // valid HTML5 even when WordPress wraps an <iframe> inside a <p>.
  return (
    `<span class="keploy-yt-embed" data-keploy-yt-card="${videoId}">` +
      `<span class="keploy-yt-embed-header">` +
        `<span class="keploy-yt-embed-badge">YouTube Video</span>` +
        titleMarkup +
      `</span>` +
      `<span class="keploy-yt-embed-actions">` +
        `<button type="button" class="keploy-yt-embed-play" data-keploy-yt-embed="${videoId}"${startAttr}${titleAttr} aria-label="${ariaLabel}">` +
          `<svg class="keploy-yt-embed-icon" viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>` +
          `<span>Play video</span>` +
        `</button>` +
        `<a class="keploy-yt-embed-link" href="${escapeHtml(watchUrl)}" target="_blank" rel="noopener noreferrer">Watch on YouTube</a>` +
      `</span>` +
      `<span class="keploy-yt-embed-note">Loads from youtube-nocookie.com only when you click Play video.</span>` +
    `</span>`
  );
}

export function renderExternalEmbedFallback(
  rawUrl: string,
  decodeEntities = true,
): string {
  const safeUrl = sanitizeSafeHttpUrl(rawUrl, decodeEntities);
  if (!safeUrl) return "";
  return (
    `<span class="keploy-embed-fallback">` +
      `<a class="keploy-embed-fallback-link" href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">Open embedded content</a>` +
    `</span>`
  );
}

function isElementNode(node: Node): node is Element {
  return "tagName" in node && "namespaceURI" in node;
}

function isTextNode(node: Node): node is TextNode {
  return node.nodeName === "#text";
}

function buildAttrMap(el: Element): Map<string, string> {
  const map = new Map<string, string>();
  for (let i = 0; i < el.attrs.length; i++) {
    const attr = el.attrs[i];
    const name = attr.name.toLowerCase();
    if (!map.has(name)) {
      map.set(name, attr.value);
    }
  }
  return map;
}

function findObjectParamUrl(el: Element): string | null {
  if (!el.childNodes) return null;
  for (let i = 0; i < el.childNodes.length; i++) {
    const child = el.childNodes[i];
    if (!isElementNode(child)) continue;
    if (child.tagName === "param" && child.namespaceURI === HTML_NS) {
      const paramAttrs = buildAttrMap(child);
      const paramName = (paramAttrs.get("name") || "").trim().toLowerCase();
      if (paramName === "movie" || paramName === "src" || paramName === "data") {
        const val = paramAttrs.get("value");
        if (val && val.trim()) {
          return val;
        }
      }
    }
  }
  return null;
}

function rewriteEmbedElement(el: Element): string {
  const attrs = buildAttrMap(el);
  let src: string | null =
    el.tagName === "object" ? attrs.get("data") ?? null : attrs.get("src") ?? null;

  if (!src || !src.trim() || src.trim().toLowerCase() === "about:blank") {
    if (el.tagName === "object") {
      src =
        attrs.get("src") ??
        attrs.get("data-src") ??
        attrs.get("data-lazy-src") ??
        findObjectParamUrl(el) ??
        null;
    } else {
      src = attrs.get("data-src") ?? attrs.get("data-lazy-src") ?? null;
    }
  }

  if (!src) {
    return "";
  }

  // parse5 already decoded HTML attribute entities once; pass
  // decodeEntities=false so intentional sequences like `&amp;amp;` are not
  // double-decoded.
  const yt = extractYouTubeEmbedInfo(src, false);
  if (yt) {
    const title = attrs.get("title") ?? attrs.get("aria-label") ?? undefined;
    return renderYouTubePlaceholder(yt.videoId, {
      title,
      startSeconds: yt.startSeconds,
    });
  }

  return renderExternalEmbedFallback(src, false);
}

/**
 * Prevents serialized inner <noscript> HTML (for example an attribute value
 * decoded from `&lt;/noscript&gt;`) from closing the enclosing <noscript>
 * rawtext element when scripting is enabled.
 */
function neutralizeNoscriptCloseTag(serializedInner: string): string {
  return serializedInner.replace(/<\/(noscript)/gi, "&lt;/$1");
}

function fragmentHasHtmlEmbed(
  parent: ParentNode,
  scriptingEnabled: boolean,
): boolean {
  const children = parent.childNodes;
  for (let idx = 0; idx < children.length; idx++) {
    const node = children[idx];
    if (!isElementNode(node)) continue;

    if (isHtmlEmbedElement(node)) {
      return true;
    }

    if (node.tagName === "template" && node.namespaceURI === HTML_NS) {
      const tpl = node as Template;
      if (tpl.content && fragmentHasHtmlEmbed(tpl.content, false)) {
        return true;
      }
      if (node.childNodes && fragmentHasHtmlEmbed(node, false)) {
        return true;
      }
      continue;
    }

    if (node.tagName === "noscript" && node.namespaceURI === HTML_NS) {
      if (
        scriptingEnabled &&
        node.childNodes.length > 0 &&
        node.childNodes.every(isTextNode)
      ) {
        const rawText = node.childNodes.map((n) => n.value).join("");
        if (EMBED_TAG_HINT_RE.test(rawText)) {
          const innerFrag = parseDivFragment(rawText, false);
          if (fragmentHasHtmlEmbed(innerFrag, false)) {
            return true;
          }
        }
      } else if (
        node.childNodes.length > 0 &&
        fragmentHasHtmlEmbed(node, scriptingEnabled)
      ) {
        return true;
      }
      continue;
    }

    if (
      node.childNodes &&
      node.childNodes.length > 0 &&
      fragmentHasHtmlEmbed(node, scriptingEnabled)
    ) {
      return true;
    }
  }
  return false;
}

function sanitizeFragmentNodes(
  parent: ParentNode,
  scriptingEnabled: boolean,
): boolean {
  let changed = false;
  const children = parent.childNodes;

  for (let idx = 0; idx < children.length; idx++) {
    const node = children[idx];
    if (!isElementNode(node)) {
      continue;
    }

    // Rewrite every HTML-namespace <iframe>, <object>, and <embed> element
    // (including inside <template> fragments and <svg>/<math> HTML integration
    // points).
    if (isHtmlEmbedElement(node)) {
      const replacementHtml = rewriteEmbedElement(node);
      const replacementNodes = replacementHtml
        ? parseDivFragment(replacementHtml, true).childNodes
        : [];
      for (let r = 0; r < replacementNodes.length; r++) {
        replacementNodes[r].parentNode = parent;
      }
      children.splice(idx, 1, ...replacementNodes);
      idx += replacementNodes.length - 1;
      changed = true;
      continue;
    }

    // <template> stores its inert subtree on `.content`.
    if (node.tagName === "template" && node.namespaceURI === HTML_NS) {
      const tpl = node as Template;
      if (tpl.content && sanitizeFragmentNodes(tpl.content, false)) {
        changed = true;
      }
      if (node.childNodes && node.childNodes.length > 0) {
        if (sanitizeFragmentNodes(node, false)) {
          changed = true;
        }
      }
      continue;
    }

    // With scriptingEnabled=true, HTML5 parses <noscript> children as a raw
    // text node. Re-parse that text with scriptingEnabled=false in a <div>
    // context so no-JS browsers also receive sanitized placeholders, and
    // neutralize any </noscript sequence so decoded attribute values cannot
    // break out.
    if (node.tagName === "noscript" && node.namespaceURI === HTML_NS) {
      if (
        scriptingEnabled &&
        node.childNodes.length > 0 &&
        node.childNodes.every(isTextNode)
      ) {
        const rawText = node.childNodes.map((n) => n.value).join("");
        if (EMBED_TAG_HINT_RE.test(rawText)) {
          const innerFrag = parseDivFragment(rawText, false);
          if (sanitizeFragmentNodes(innerFrag, false)) {
            const safeInner = neutralizeNoscriptCloseTag(serialize(innerFrag));
            node.childNodes = [
              {
                nodeName: "#text",
                value: safeInner,
                parentNode: node,
              } as TextNode,
            ];
            changed = true;
          }
        }
      } else if (
        node.childNodes.length > 0 &&
        sanitizeFragmentNodes(node, scriptingEnabled)
      ) {
        changed = true;
      }
      continue;
    }

    if (node.childNodes && node.childNodes.length > 0) {
      if (sanitizeFragmentNodes(node, scriptingEnabled)) {
        changed = true;
      }
    }
  }

  return changed;
}

/**
 * Rewrites every <iframe>, <object>, and <embed> in CMS HTML to a fixed point
 * across both JS-enabled and JS-disabled HTML5 parsing in a <div> fragment
 * context so zero raw embeds reach SSR or first paint.
 */
export function sanitizePostEmbeds(html: string): string {
  if (!html || !EMBED_TAG_HINT_RE.test(html)) {
    return html;
  }

  let current = html;

  for (let pass = 0; pass < MAX_SANITIZE_PASSES; pass++) {
    let passChanged = false;

    const fragOn = parseDivFragment(current, true);
    if (sanitizeFragmentNodes(fragOn, true)) {
      current = serialize(fragOn);
      passChanged = true;
    }

    const fragOff = parseDivFragment(current, false);
    if (sanitizeFragmentNodes(fragOff, false)) {
      current = serialize(fragOff);
      passChanged = true;
    }

    if (!passChanged) {
      return current;
    }
  }

  // Fail closed if an adversarial roundtrip still leaves any <iframe>,
  // <object>, or <embed> after MAX_SANITIZE_PASSES iterations under either
  // scripting mode.
  const stillHasEmbed =
    fragmentHasHtmlEmbed(parseDivFragment(current, true), true) ||
    fragmentHasHtmlEmbed(parseDivFragment(current, false), false);
  if (stillHasEmbed) {
    return current.replace(/<(\/?(?:iframe|object|embed)\b)/gi, "&lt;$1");
  }

  return current;
}

/**
 * Client click-to-play upgrade: replaces the placeholder card with a
 * youtube-nocookie.com <iframe> ONLY after an explicit user click and moves
 * keyboard focus onto the newly mounted iframe.
 */
export function mountYouTubeEmbed(triggerEl: HTMLElement): HTMLIFrameElement | null {
  const videoId = triggerEl.getAttribute("data-keploy-yt-embed") || "";
  const startSeconds = triggerEl.getAttribute("data-keploy-yt-start");
  const embedUrl = buildYouTubeNoCookieEmbedUrl(videoId, startSeconds);
  if (!embedUrl) return null;

  const card = triggerEl.closest("[data-keploy-yt-card]") || triggerEl.parentElement;
  if (!card || !triggerEl.ownerDocument) return null;

  const iframe = triggerEl.ownerDocument.createElement("iframe");
  iframe.src = embedUrl;
  iframe.title =
    triggerEl.getAttribute("data-keploy-yt-title") || "YouTube video player";
  iframe.allow =
    "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
  iframe.allowFullscreen = true;
  iframe.referrerPolicy = "strict-origin-when-cross-origin";
  iframe.className = "keploy-yt-embed-frame";
  iframe.tabIndex = -1;

  card.replaceChildren(iframe);
  card.classList.add("keploy-yt-embed-active");
  if (typeof iframe.focus === "function") {
    iframe.focus();
  }
  return iframe;
}
