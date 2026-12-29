export interface PostVideo {
  youtubeId: string;
  title: string;
  description?: string;
  /** ISO 8601, from the YouTube Data API. Missing when the API was unavailable. */
  uploadDate?: string;
  /** ISO 8601 duration, from the YouTube Data API. Omitted for zero (live streams). */
  duration?: string;
  thumbnailUrl: string;
  orientation: "landscape" | "portrait";
  /** Owning channel, from the YouTube Data API. */
  channelId?: string;
}

export interface EmbedMatch {
  youtubeId: string;
  /** Orientation implied by the WordPress markup (aspect class or iframe size). */
  orientation?: PostVideo["orientation"];
  /** Fallback title from the iframe's title attribute. */
  title?: string;
  /** Caption HTML the writer added to the embed block. */
  caption?: string;
  /** Player parameters from the embed (start, end, list, loop…), serialised for the iframe src. */
  params?: string;
  /** WordPress alignment class on the embed block (alignwide, aligncenter…). */
  align?: string;
}

const NOT_VIDEO_IDS = new Set(["videoseries", "live_stream"]);
const ID_IN_URL =
  /(?:youtube(?:-nocookie)?\.com\/(?:embed\/|shorts\/|live\/|watch\?(?:[^"'\s<>]*?&(?:amp;)?)?v=)|youtu\.be\/)([\w-]{11})(?![\w-])/i;
const YOUTUBE_URL = /(?:https?:)?\/\/(?:www\.|m\.)?(?:youtube(?:-nocookie)?\.com|youtu\.be)\/[^\s"'<>]*/i;
// A <div> holding nothing but an iframe (Custom HTML responsive wrapper, replaced whole so no
// height-0 box is left), a <p> containing an iframe (split around the player so no <p><figure>
// is left), or a bare iframe.
// An iframe whose body can't contain another iframe tag, so a match never runs past its own
// </iframe> into later content.
const IFRAME = String.raw`<iframe\b[^>]*>(?:(?!<\/?iframe\b)[\s\S])*<\/iframe>`;
const IFRAME_SOURCE =
  String.raw`<div\b[^>]*>\s*` + IFRAME + String.raw`\s*<\/div>` +
  String.raw`|<p\b[^>]*>(?:(?!<\/?p\b)[\s\S])*?` + IFRAME + String.raw`(?:(?!<\/?p\b)[\s\S])*?<\/p>` +
  "|" + IFRAME;
const IFRAME_REGEX = new RegExp(IFRAME_SOURCE, "gi");
// A <figure> (WordPress embed block, or any figure that may hold an iframe), or the above.
const EMBED_REGEX = new RegExp(String.raw`<figure\b[^>]*>[\s\S]*?<\/figure>|` + IFRAME_SOURCE, "gi");
// Set aside before converting and restored untouched: <noscript> fallbacks (lazy-load plugins)
// and code samples, wherever they sit (even inside a paragraph being split).
const PROTECTED = /<(noscript|pre|code)\b[^>]*>[\s\S]*?<\/\1>/gi;

function withProtectedBlocks(html: string, convert: (masked: string) => string): string {
  const saved: string[] = [];
  const masked = html.replace(PROTECTED, (block) => `\u0000${saved.push(block) - 1}\u0000`);
  // Leaves placeholders it didn't create alone (nested calls run on already-masked text).
  return convert(masked).replace(/\u0000(\d+)\u0000/g, (m, i) => saved[Number(i)] ?? m);
}
const PARAGRAPH_SPLIT = new RegExp(String.raw`^(<p\b[^>]*>)([\s\S]*?)(` + IFRAME + String.raw`)([\s\S]*)<\/p>$`, "i");
const INLINE_TAG = /<(\/?)(a|abbr|b|cite|code|em|i|label|mark|q|s|small|span|strong|sub|sup|u)\b[^>]*>/gi;

/** True when every inline element opened in `html` is also closed there. */
function inlineBalanced(html: string): boolean {
  let depth = 0;
  const re = new RegExp(INLINE_TAG);
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) depth += m[1] ? -1 : 1;
  return depth === 0;
}
// Embed parameters that shouldn't carry over: we set autoplay ourselves, the rest is tracking.
const DROPPED_PARAMS = new Set(["autoplay", "feature", "si", "enablejsapi", "origin", "widget_referrer", "v", "t", "start"]);

const attr = (tag: string, name: string) =>
  tag.match(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i"))?.slice(2).find((v) => v !== undefined);

const codePoint = (n: number, entity: string) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : entity);

const decode = (s: string) =>
  s
    .replace(/&#(\d+);/g, (m, n) => codePoint(Number(n), m))
    .replace(/&#x([\da-f]+);/gi, (m, n) => codePoint(parseInt(n, 16), m))
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

export const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** `start=90`, `t=90`, `t=90s` or `t=1h2m3s` from a YouTube URL. */
function parseStart(url: string): number | undefined {
  const q = decode(url);
  const start = Number(q.match(/[?&#]start=(\d+)/)?.[1]);
  if (start) return start;
  const t = q.match(/[?&#]t=(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?(?=&|#|$)/);
  if (!t) return undefined;
  const seconds = Number(t[1] || 0) * 3600 + Number(t[2] || 0) * 60 + Number(t[3] || 0);
  return seconds || undefined;
}

/**
 * Parameters to pass to the player. An embed URL keeps all of its own (end, list,
 * loop, mute, cc_load_policy…); a watch/share URL only carries its playlist. The
 * start time is normalised to `start`.
 */
function playerParams(url: string): string | undefined {
  const decoded = decode(url);
  const isEmbed = /\/embed\//i.test(decoded);
  const params = new URLSearchParams();
  new URLSearchParams(decoded.split("?")[1]?.split("#")[0] || "").forEach((v, k) => {
    if (DROPPED_PARAMS.has(k)) return;
    if (isEmbed || k === "list" || k === "index") params.set(k, v);
  });
  const start = parseStart(decoded);
  if (start) params.set("start", String(start));
  return params.toString() || undefined;
}

const EMBED_SRC = /^(?:https?:)?\/\/(?:www\.)?youtube(?:-nocookie)?\.com\/embed\//i;

/** The iframe's YouTube URL: `src`, or `data-src` when a lazy-load plugin moved it there. */
function iframeSrc(iframe: string): string {
  return [attr(iframe, "src"), attr(iframe, "data-src")].find((u) => u && EMBED_SRC.test(u)) || attr(iframe, "src") || "";
}

function sizeOrientation(iframe: string): PostVideo["orientation"] | undefined {
  const w = Number(attr(iframe, "width"));
  const h = Number(attr(iframe, "height"));
  if (!w || !h) return undefined;
  return h > w ? "portrait" : "landscape";
}

function parseEmbed(markup: string): EmbedMatch | null {
  if (markup.toLowerCase().startsWith("<figure")) {
    const open = markup.match(/^<figure\b[^>]*>/i)![0];
    const classes = ` ${attr(open, "class") || ""} `;
    if (!/\swp-block-embed\s/.test(classes) || !/\sis-provider-youtube\s/.test(classes)) return null;
    const iframe = markup.match(/<iframe\b[^>]*>/i)?.[0];
    const url = (iframe && iframeSrc(iframe)) || markup.match(YOUTUBE_URL)?.[0] || "";
    const id = url.match(ID_IN_URL)?.[1];
    if (!id || NOT_VIDEO_IDS.has(id)) return null;
    const caption = markup.match(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i)?.[1].trim();
    const aspect = classes.match(/\swp-embed-aspect-(\d+)-(\d+)\s/);
    return {
      youtubeId: id,
      orientation: aspect ? (Number(aspect[2]) > Number(aspect[1]) ? "portrait" : "landscape") : iframe ? sizeOrientation(iframe) : undefined,
      title: iframe ? attr(iframe, "title") : undefined,
      caption: caption || undefined,
      params: playerParams(url),
      align: classes.match(/\s(align(?:wide|full|center|left|right))\s/)?.[1],
    };
  }
  const iframe = markup.match(/<iframe\b[^>]*>/i)?.[0] || "";
  const src = iframeSrc(iframe);
  const id = EMBED_SRC.test(src) ? src.match(ID_IN_URL)?.[1] : undefined;
  if (!id || NOT_VIDEO_IDS.has(id)) return null;
  return { youtubeId: id, orientation: sizeOrientation(iframe), title: attr(iframe, "title"), params: playerParams(src) };
}

type OnEmbed = (embed: EmbedMatch) => string;

/** Runs `onEmbed` for every YouTube embed and swaps the markup for its return value. */
function transformEmbeds(html: string, onEmbed: OnEmbed): string {
  return html.replace(EMBED_REGEX, (markup) => {
    if (/^<figure/i.test(markup)) {
      const embed = parseEmbed(markup);
      if (embed) return onEmbed(embed);
      // Not an embed block, but a Custom HTML figure can still hold a YouTube iframe.
      return markup.replace(IFRAME_REGEX, (inner) => replaceIframeMarkup(inner, onEmbed));
    }
    return replaceIframeMarkup(markup, onEmbed);
  });
}

function replaceIframeMarkup(markup: string, onEmbed: OnEmbed): string {
  if (/^<p\b/i.test(markup)) {
    // <p>text <iframe> text</p> → <p>text</p> player <p>text</p>
    const [, open, before, iframe, after] = markup.match(PARAGRAPH_SPLIT)!;
    // Inside an inline wrapper (<span>, <a>…) a split would cut it open: leave the paragraph as is.
    if (!inlineBalanced(before)) return markup;
    // The id stays on the first half that is kept; it never appears twice.
    const openRest = open.replace(/\s+id\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/i, "");
    const embed = parseEmbed(iframe);
    if (!embed) {
      // A non-YouTube iframe first (Vimeo, CodePen…): keep it, and look for YouTube in the rest.
      const rest = `${openRest}${after}</p>`;
      return findYouTubeEmbeds(rest).length ? `${open}${before}${iframe}</p>${transformEmbeds(rest, onEmbed)}` : markup;
    }
    if (isBlank(before) && isBlank(after)) return withId(onEmbed(embed), attr(open, "id"));
    if (isBlank(before)) return onEmbed(embed) + transformEmbeds(`${open}${after}</p>`, onEmbed);
    return `${open}${before}</p>` + onEmbed(embed) + (isBlank(after) ? "" : transformEmbeds(`${openRest}${after}</p>`, onEmbed));
  }
  const embed = parseEmbed(markup);
  if (!embed) return markup;
  if (!/^<div\b/i.test(markup)) return onEmbed(embed);
  const open = markup.match(/^<div\b[^>]*>/i)![0];
  // A structural div (a Columns column…) keeps its own layout: convert only the iframe inside it.
  if (!isResponsiveWrapper(open)) return markup.replace(new RegExp(IFRAME, "i"), () => onEmbed(embed));
  // A responsive wrapper replaced whole hands its id to the player, so anchor links still land.
  return withId(onEmbed(embed), attr(open, "id"));
}

/** The classic "fluid video" wrapper: height 0 with a padding ratio, or a video/embed class. */
function isResponsiveWrapper(divOpenTag: string): boolean {
  const style = attr(divOpenTag, "style") || "";
  const cls = attr(divOpenTag, "class") || "";
  return (
    /padding-(?:bottom|top)\s*:\s*[\d.]+%/i.test(style) ||
    /(?:^|;)\s*height\s*:\s*0(?:px)?\s*(?:;|$)/i.test(style) ||
    /(?:^|[\s_-])(?:video|embed|responsive|iframe|youtube)/i.test(cls)
  );
}

/** `&nbsp;` and `<br>` alone would leave an empty paragraph behind. */
const isBlank = (html: string) => !html.replace(/&nbsp;|&#160;|<br\s*\/?>/gi, "").trim();

const withId = (html: string, id: string | undefined) =>
  id && html.startsWith("<figure") ? html.replace(/^<figure/, `<figure id="${escapeHtml(decode(id))}"`) : html;

/** YouTube embeds in post HTML, in order, first occurrence of each id. */
export function findYouTubeEmbeds(html: string): EmbedMatch[] {
  const byId = new Map<string, EmbedMatch>();
  withProtectedBlocks(html, (masked) =>
    transformEmbeds(masked, (embed) => {
      if (!byId.has(embed.youtubeId)) byId.set(embed.youtubeId, embed);
      return "";
    })
  );
  return Array.from(byId.values());
}

export function fallbackVideo(embed: EmbedMatch): PostVideo {
  return {
    youtubeId: embed.youtubeId,
    title: embed.title ? decode(embed.title) : "",
    thumbnailUrl: `https://i.ytimg.com/vi/${embed.youtubeId}/hqdefault.jpg`,
    orientation: embed.orientation || "landscape",
  };
}

/**
 * Click-to-load player: a poster and a real watch link; post-body swaps in the iframe on click.
 * The frame is always 16:9. A portrait source (Shorts) shows its poster whole on black, the same
 * pillarbox the YouTube player draws after the click, instead of a cropped poster or a 9:16 frame.
 */
export function renderVideoFacade(video: PostVideo, options: { caption?: string; params?: string; align?: string } = {}): string {
  const label = escapeHtml(video.title || "YouTube video");
  const pillarbox = video.orientation === "portrait";
  const params = new URLSearchParams(options.params || "");
  const watch = new URLSearchParams({ v: video.youtubeId });
  if (params.get("list")) watch.set("list", params.get("list")!);
  if (params.get("list") && params.get("index")) watch.set("index", params.get("index")!);
  if (params.get("start")) watch.set("t", `${params.get("start")}s`);
  return (
    `<figure class="blog-video${pillarbox ? " blog-video--pillarbox" : ""}${options.align ? ` ${options.align}` : ""}" data-testid="blog-video">` +
    `<div class="blog-video__frame">` +
    `<a class="blog-video__play" href="${escapeHtml(`https://www.youtube.com/watch?${watch}`)}" ` +
    `data-video-id="${video.youtubeId}"${options.params ? ` data-video-params="${escapeHtml(options.params)}"` : ""} ` +
    `data-video-title="${label}" aria-label="Play video: ${label}">` +
    `<img src="${escapeHtml(video.thumbnailUrl)}" alt="" width="1280" height="720" loading="lazy" decoding="async">` +
    `<span class="blog-video__icon" aria-hidden="true"></span>` +
    `</a></div>` +
    (options.caption ? `<figcaption>${options.caption}</figcaption>` : "") +
    `</figure>`
  );
}

/** Replaces every YouTube embed in the post HTML with the click-to-load player. */
export function replaceYouTubeEmbeds(html: string, videos: PostVideo[]): string {
  const byId = new Map(videos.map((v) => [v.youtubeId, v]));
  return withProtectedBlocks(html, (masked) =>
    transformEmbeds(masked, (embed) => {
      const video = byId.get(embed.youtubeId) || fallbackVideo(embed);
      // The WordPress block's aspect is what the writer chose; the API's is the fallback.
      const orientation = embed.orientation || video.orientation;
      return renderVideoFacade({ ...video, orientation }, { caption: embed.caption, params: embed.params, align: embed.align });
    })
  );
}

/** True when the video has everything Google requires for a VideoObject. */
export const hasVideoSchemaFields = (v: PostVideo) => Boolean(v.title && v.thumbnailUrl && v.uploadDate);
