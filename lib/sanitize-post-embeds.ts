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

// HTML5 rawtext, RCDATA, script, and plaintext elements whose content is NOT
// tokenized as regular tags/comments until their matching closing tag (or EOF
// for plaintext). Deliberately excludes <noscript> and <template> so embeds
// inside them are still sanitized.
const RAW_CONTENT_TAGS = new Set([
  "style",
  "script",
  "textarea",
  "title",
  "xmp",
  "noembed",
  "noframes",
  "plaintext",
]);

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

function isAsciiWhitespace(ch: string): boolean {
  return ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === "\f";
}

function isAsciiAlpha(ch: string | undefined): boolean {
  if (!ch) return false;
  const code = ch.charCodeAt(0);
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function isTagBoundary(ch: string | undefined): boolean {
  return ch === undefined || isAsciiWhitespace(ch) || ch === "/" || ch === ">";
}

/**
 * Advances past an HTML5 comment starting at `start` ("<!--").
 * Matches WHATWG HTML5 §13.2.5.45-50:
 *   - Abrupt closes: "<!-->" and "<!--->"
 *   - Standard / bang closes: "-->" and "--!>"
 *   - Unclosed comment: runs to EOF
 */
function findHtml5CommentEnd(html: string, start: number): number {
  const len = html.length;
  const afterOpen = start + 4;
  if (afterOpen >= len) return len;
  if (html[afterOpen] === ">") return afterOpen + 1;
  if (html[afterOpen] === "-" && html[afterOpen + 1] === ">") {
    return afterOpen + 2;
  }

  for (let k = afterOpen; k < len; k++) {
    if (html[k] === "-" && html[k + 1] === "-") {
      if (html[k + 2] === ">") return k + 3;
      if (html[k + 2] === "!" && html[k + 3] === ">") return k + 4;
    }
  }
  return len;
}

/**
 * Advances past an HTML5 markup declaration or bogus comment (e.g. `<!...>`,
 * `<?...>`, `</non-alpha...>`) to the next `>` (or EOF).
 */
function findBogusCommentEnd(html: string, start: number): number {
  const gt = html.indexOf(">", start);
  return gt === -1 ? html.length : gt + 1;
}

interface ScannedTag {
  end: number;
  selfClosing: boolean;
  closed: boolean;
}

interface ParsedIframeStartTag extends ScannedTag {
  attrs: Map<string, string>;
}

/**
 * Sequential HTML5-aware tag/attribute scanner starting immediately after a tag
 * name. Enters quoted value mode ONLY immediately after `=`, terminates unquoted
 * values at ASCII whitespace or `>`, and respects `/` as an attribute separator
 * when not followed by `>`. When `attrs` is provided, populates it with
 * first-occurrence-wins decoded attribute values.
 */
function scanHtml5TagAttributes(
  html: string,
  startPos: number,
  attrs?: Map<string, string>,
): ScannedTag {
  const len = html.length;
  let pos = startPos;

  while (pos < len) {
    while (pos < len && isAsciiWhitespace(html[pos])) pos++;
    if (pos >= len) {
      return { end: len, selfClosing: false, closed: false };
    }

    const ch = html[pos];
    if (ch === ">") {
      return { end: pos + 1, selfClosing: false, closed: true };
    }
    if (ch === "/") {
      if (html[pos + 1] === ">") {
        return { end: pos + 2, selfClosing: true, closed: true };
      }
      pos++;
      continue;
    }

    const nameStart = pos;
    while (
      pos < len &&
      !isAsciiWhitespace(html[pos]) &&
      html[pos] !== "=" &&
      html[pos] !== ">" &&
      html[pos] !== "/"
    ) {
      pos++;
    }
    const attrName = attrs ? html.slice(nameStart, pos).toLowerCase() : "";

    while (pos < len && isAsciiWhitespace(html[pos])) pos++;

    let rawValue = "";
    if (pos < len && html[pos] === "=") {
      pos++;
      while (pos < len && isAsciiWhitespace(html[pos])) pos++;

      if (pos < len && (html[pos] === '"' || html[pos] === "'")) {
        const quote = html[pos];
        pos++;
        const valStart = pos;
        while (pos < len && html[pos] !== quote) {
          pos++;
        }
        if (attrs) rawValue = html.slice(valStart, pos);
        if (pos < len && html[pos] === quote) {
          pos++;
        } else {
          if (attrs && attrName && !attrs.has(attrName)) {
            attrs.set(attrName, decodeHtmlAttrEntities(rawValue));
          }
          return { end: len, selfClosing: false, closed: false };
        }
      } else {
        const valStart = pos;
        while (pos < len && !isAsciiWhitespace(html[pos]) && html[pos] !== ">") {
          pos++;
        }
        if (attrs) rawValue = html.slice(valStart, pos);
      }
    }

    if (attrs && attrName && !attrs.has(attrName)) {
      attrs.set(attrName, decodeHtmlAttrEntities(rawValue));
    }
  }

  return { end: len, selfClosing: false, closed: false };
}

function parseIframeStartTag(html: string, start: number): ParsedIframeStartTag {
  const attrs = new Map<string, string>();
  const scanned = scanHtml5TagAttributes(html, start + 7, attrs);
  return {
    attrs,
    end: scanned.end,
    selfClosing: scanned.selfClosing,
    closed: scanned.closed,
  };
}

function findRawContentEnd(
  html: string,
  afterOpenTag: number,
  tagName: string,
): number {
  const len = html.length;
  if (tagName === "plaintext") return len;

  const closeNeedleLen = tagName.length;
  for (let k = afterOpenTag; k < len; k++) {
    if (html[k] !== "<" || html[k + 1] !== "/") continue;
    const nameEnd = k + 2 + closeNeedleLen;
    if (
      html.slice(k + 2, nameEnd).toLowerCase() === tagName &&
      isTagBoundary(html[nameEnd])
    ) {
      return scanHtml5TagAttributes(html, nameEnd).end;
    }
  }
  return len;
}

function findIframeCloseEnd(html: string, afterOpenTag: number): number {
  const len = html.length;
  for (let k = afterOpenTag; k < len; k++) {
    if (html[k] !== "<") continue;
    if (
      html.slice(k + 1, k + 8).toLowerCase() === "/iframe" &&
      isTagBoundary(html[k + 8])
    ) {
      return scanHtml5TagAttributes(html, k + 8).end;
    }
    if (
      html.slice(k + 1, k + 7).toLowerCase() === "iframe" &&
      isTagBoundary(html[k + 7])
    ) {
      // Another <iframe> starts before any closing </iframe>: treat the first
      // tag as unclosed so prose between the two tags is preserved.
      return afterOpenTag;
    }
  }
  return afterOpenTag;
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

function rewriteIframeFromAttrs(attrs: Map<string, string>): string {
  let src = attrs.get("src") ?? null;
  if (!src || !src.trim() || src.trim().toLowerCase() === "about:blank") {
    src = attrs.get("data-src") ?? attrs.get("data-lazy-src") ?? null;
  }

  if (!src) {
    return "";
  }

  // `parseIframeStartTag` already decoded attribute entities once; pass
  // decodeEntities=false so intentional sequences like `&amp;amp;` are not
  // double-decoded.
  const yt = extractYouTubeEmbedInfo(src, false);
  if (yt) {
    const title = attrs.get("title") ?? undefined;
    return renderYouTubePlaceholder(yt.videoId, {
      title,
      startSeconds: yt.startSeconds,
    });
  }

  return renderExternalEmbedFallback(src, false);
}

/**
 * Rewrites every <iframe> in CMS HTML so zero raw iframes reach SSR or first paint.
 */
export function sanitizePostEmbeds(html: string): string {
  if (!html || !/<\s*\/?\s*iframe\b/i.test(html)) {
    return html;
  }

  const len = html.length;
  const out: string[] = [];
  let cursor = 0;
  let i = 0;

  while (i < len) {
    const nextLt = html.indexOf("<", i);
    if (nextLt === -1) {
      break;
    }
    i = nextLt;

    const nextCh = html[i + 1];

    // 1. HTML5 comments (`<!--`) vs markup declarations / bogus comments (`<!...`)
    if (nextCh === "!") {
      const end = html.startsWith("<!--", i)
        ? findHtml5CommentEnd(html, i)
        : findBogusCommentEnd(html, i + 2);
      out.push(html.slice(cursor, end));
      cursor = end;
      i = end;
      continue;
    }

    // 2. Processing instructions (`<?...`) — HTML5 bogus comment to next `>`
    if (nextCh === "?") {
      const end = findBogusCommentEnd(html, i + 2);
      out.push(html.slice(cursor, end));
      cursor = end;
      i = end;
      continue;
    }

    // 3. End tags (`</...`) — valid end tags, stray `</iframe>`, or bogus comments
    if (nextCh === "/") {
      const thirdCh = html[i + 2];
      if (thirdCh === undefined) {
        break;
      }
      if (thirdCh === ">") {
        // Empty end tag `</>`
        const end = i + 3;
        out.push(html.slice(cursor, end));
        cursor = end;
        i = end;
        continue;
      }
      if (!isAsciiAlpha(thirdCh)) {
        // HTML5 bogus comment (e.g. `</<!--x>`, `</123>`)
        const end = findBogusCommentEnd(html, i + 2);
        out.push(html.slice(cursor, end));
        cursor = end;
        i = end;
        continue;
      }

      let nameEnd = i + 2;
      while (nameEnd < len && !isTagBoundary(html[nameEnd])) {
        nameEnd++;
      }
      const tagName = html.slice(i + 2, nameEnd).toLowerCase();
      const scanned = scanHtml5TagAttributes(html, nameEnd);

      if (tagName === "iframe") {
        // Strip stray closing </iframe...> tag
        out.push(html.slice(cursor, i));
        cursor = scanned.end;
        i = scanned.end;
        continue;
      }

      out.push(html.slice(cursor, scanned.end));
      cursor = scanned.end;
      i = scanned.end;
      continue;
    }

    // 4. Start tags (`<[a-zA-Z]...`)
    if (isAsciiAlpha(nextCh)) {
      let nameEnd = i + 1;
      while (nameEnd < len && !isTagBoundary(html[nameEnd])) {
        nameEnd++;
      }
      const tagName = html.slice(i + 1, nameEnd).toLowerCase();

      if (tagName === "iframe") {
        out.push(html.slice(cursor, i));
        const parsed = parseIframeStartTag(html, i);
        if (!parsed.closed) {
          // Unclosed/malformed <iframe tag: strip fail-closed to EOF.
          cursor = parsed.end;
          i = parsed.end;
          continue;
        }

        const end = parsed.selfClosing
          ? parsed.end
          : findIframeCloseEnd(html, parsed.end);
        out.push(rewriteIframeFromAttrs(parsed.attrs));
        cursor = end;
        i = end;
        continue;
      }

      // Non-iframe start tag: advance past all attributes verbatim so `<!--`
      // or `<iframe...>` inside quoted attribute values is never misparsed.
      const scanned = scanHtml5TagAttributes(html, nameEnd);
      const end =
        scanned.closed && RAW_CONTENT_TAGS.has(tagName)
          ? findRawContentEnd(html, scanned.end, tagName)
          : scanned.end;
      out.push(html.slice(cursor, end));
      cursor = end;
      i = end;
      continue;
    }

    // Bare `<` (not a tag, comment, or declaration)
    i++;
  }

  if (cursor < len) {
    out.push(html.slice(cursor));
  }
  return out.join("");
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
