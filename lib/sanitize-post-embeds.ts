/**
 * Render-time sanitizer for third-party embeds inside WordPress post HTML.
 *
 * WordPress posts can include raw <iframe> tags (e.g. YouTube or CodePen).
 * Rendering a raw YouTube <iframe> on page load sets YouTube cookies before any
 * user interaction or consent, while CSP-blocked iframes like CodePen render as
 * broken frames.
 *
 * sanitizePostEmbeds() runs synchronously before SSR/hydration so initial HTML
 * contains ZERO <iframe> tags:
 *   - YouTube iframes become a click-to-play preview card whose Play button
 *     mounts a youtube-nocookie.com iframe ONLY on user click, paired with a
 *     plain "Watch on YouTube" fallback link.
 *   - Other http(s) third-party iframes become a safe external link.
 *   - Unsafe (javascript:/data:/vbscript:) or malformed iframes are stripped.
 */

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

// Match HTML comments verbatim so commented-out markup is never altered, then
// match self-closing <iframe ... />, paired <iframe ...>...</iframe> (without
// crossing into a subsequent <iframe>), unclosed <iframe ...>, and any stray
// closing </iframe> tags. Quote-aware so `>` inside quoted attributes is safe.
const IFRAME_OR_COMMENT_RE =
  /<!--[\s\S]*?-->|<iframe\b((?:[^>"']|"[^"]*"|'[^']*')*?)\s*\/>|<iframe\b((?:[^>"']|"[^"]*"|'[^']*')*)>(?:(?:(?!<\/?iframe\b)[\s\S])*?<\/iframe\s*>)?|<\/iframe\s*>/gi;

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

function extractAttribute(attrs: string, name: string): string | null {
  const re = new RegExp(
    `(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>\\\`]+))`,
    "i",
  );
  const match = re.exec(attrs);
  if (!match) return null;
  const raw = match[1] ?? match[2] ?? match[3] ?? "";
  return decodeHtmlAttrEntities(raw);
}

function parseStartSeconds(raw: string | null): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim().toLowerCase();
  if (/^\d+$/.test(trimmed)) {
    const secs = parseInt(trimmed, 10);
    return secs > 0 ? String(secs) : undefined;
  }
  const hms = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(trimmed);
  if (!hms || (!hms[1] && !hms[2] && !hms[3])) return undefined;
  const total =
    (hms[1] ? parseInt(hms[1], 10) * 3600 : 0) +
    (hms[2] ? parseInt(hms[2], 10) * 60 : 0) +
    (hms[3] ? parseInt(hms[3], 10) : 0);
  return total > 0 ? String(total) : undefined;
}

function parseSafeHttpUrl(rawUrl: string): URL | null {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  const decoded = decodeHtmlAttrEntities(rawUrl).trim();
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

export function sanitizeSafeHttpUrl(rawUrl: string): string | null {
  const parsed = parseSafeHttpUrl(rawUrl);
  return parsed ? parsed.toString() : null;
}

export function extractYouTubeEmbedInfo(rawUrl: string): YouTubeEmbedInfo | null {
  const parsed = parseSafeHttpUrl(rawUrl);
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

export function renderExternalEmbedFallback(rawUrl: string): string {
  const safeUrl = sanitizeSafeHttpUrl(rawUrl);
  if (!safeUrl) return "";
  return (
    `<span class="keploy-embed-fallback">` +
      `<a class="keploy-embed-fallback-link" href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">Open embedded content</a>` +
    `</span>`
  );
}

/**
 * Rewrites every <iframe> in CMS HTML so zero raw iframes reach SSR or first paint.
 */
export function sanitizePostEmbeds(html: string): string {
  if (!html || !/<\s*\/?\s*iframe\b/i.test(html)) {
    return html;
  }

  return html.replace(
    IFRAME_OR_COMMENT_RE,
    (match: string, selfClosingAttrs?: string, pairedAttrs?: string) => {
      if (match.startsWith("<!--")) {
        return match;
      }
      if (/^<\/iframe\b/i.test(match)) {
        return "";
      }

      const attrs = selfClosingAttrs ?? pairedAttrs ?? "";
      let src = extractAttribute(attrs, "src");
      if (!src || !src.trim() || src.trim().toLowerCase() === "about:blank") {
        src =
          extractAttribute(attrs, "data-src") ??
          extractAttribute(attrs, "data-lazy-src");
      }

      if (!src) {
        return "";
      }

      const yt = extractYouTubeEmbedInfo(src);
      if (yt) {
        const title = extractAttribute(attrs, "title") ?? undefined;
        return renderYouTubePlaceholder(yt.videoId, {
          title,
          startSeconds: yt.startSeconds,
        });
      }

      return renderExternalEmbedFallback(src);
    },
  );
}

/**
 * Client click-to-play upgrade: replaces the placeholder card with a
 * youtube-nocookie.com <iframe> ONLY after an explicit user click.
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

  card.replaceChildren(iframe);
  card.classList.add("keploy-yt-embed-active");
  return iframe;
}
