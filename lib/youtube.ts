import { REVALIDATE_CONTENT } from "./isr";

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

interface EmbedMatch {
  youtubeId: string;
  /** Orientation implied by the WordPress markup (aspect class or iframe size). */
  orientation?: PostVideo["orientation"];
  /** Fallback title from the iframe's title attribute. */
  title?: string;
  /** Caption HTML the writer added to the embed block. */
  caption?: string;
  /** Player parameters from the embed (start, end, list, loop…), serialised for the iframe src. */
  params?: string;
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
  const start = q.match(/[?&#]start=(\d+)/)?.[1];
  if (start) return Number(start) || undefined;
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
    const url = (iframe && attr(iframe, "src")) || markup.match(YOUTUBE_URL)?.[0] || "";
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
    };
  }
  const iframe = markup.match(/<iframe\b[^>]*>/i)?.[0] || "";
  const src = attr(iframe, "src") || "";
  const id = /^(?:https?:)?\/\/(?:www\.)?youtube(?:-nocookie)?\.com\/embed\//i.test(src) ? src.match(ID_IN_URL)?.[1] : undefined;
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
    // The second half must not repeat the paragraph's id.
    const openRest = open.replace(/\s+id\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/i, "");
    const rest = `${openRest}${after}</p>`;
    const embed = parseEmbed(iframe);
    if (!embed) {
      // A non-YouTube iframe first (Vimeo, CodePen…): keep it, and look for YouTube in the rest.
      return findYouTubeEmbeds(rest).length ? `${open}${before}${iframe}</p>${transformEmbeds(rest, onEmbed)}` : markup;
    }
    return (before.trim() ? `${open}${before}</p>` : "") + onEmbed(embed) + (after.trim() ? transformEmbeds(rest, onEmbed) : "");
  }
  const embed = parseEmbed(markup);
  return embed ? onEmbed(embed) : markup;
}

/** YouTube embeds in post HTML, in order, first occurrence of each id. */
export function findYouTubeEmbeds(html: string): EmbedMatch[] {
  const byId = new Map<string, EmbedMatch>();
  transformEmbeds(html, (embed) => {
    if (!byId.has(embed.youtubeId)) byId.set(embed.youtubeId, embed);
    return "";
  });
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
export function renderVideoFacade(video: PostVideo, options: { caption?: string; params?: string } = {}): string {
  const label = escapeHtml(video.title || "YouTube video");
  const pillarbox = video.orientation === "portrait";
  const params = new URLSearchParams(options.params || "");
  const watch = new URLSearchParams({ v: video.youtubeId });
  if (params.get("list")) watch.set("list", params.get("list")!);
  if (params.get("list") && params.get("index")) watch.set("index", params.get("index")!);
  if (params.get("start")) watch.set("t", `${params.get("start")}s`);
  return (
    `<figure class="blog-video${pillarbox ? " blog-video--pillarbox" : ""}" data-testid="blog-video">` +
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
  return transformEmbeds(html, (embed) => {
    const video = byId.get(embed.youtubeId) || fallbackVideo(embed);
    // The WordPress block's aspect is what the writer chose; the API's is the fallback.
    const orientation = embed.orientation || video.orientation;
    return renderVideoFacade({ ...video, orientation }, { caption: embed.caption, params: embed.params });
  });
}

// Half the revalidate interval, so a regeneration never reuses metadata older than one interval.
const CACHE_TTL_MS = (REVALIDATE_CONTENT * 1000) / 2;
// "Not returned" (private, scheduled or deleted) is rechecked sooner: a scheduled video may go live.
const NOT_FOUND_TTL_MS = 60 * 60 * 1000;
const API_PAUSE_MS = 10 * 60 * 1000;
const CACHE_MAX = 1000;
// Expired entries stay as the fallback for a failed refresh, so the map is capped instead.
// `video: null` records "the API doesn't return this id" (deleted/private) for the same TTL.
const cache = new Map<string, { video: PostVideo | null; fetchedAt: number }>();
const remember = (id: string, video: PostVideo | null, fetchedAt: number) => {
  cache.delete(id);
  cache.set(id, { video, fetchedAt });
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
};
let warnedNoKey = false;
const warnedPortrait = new Set<string>();
const warnedNotFound = new Set<string>();
let apiPausedUntil = 0;

const firstParagraph = (text: string) => {
  const p = text.split(/\n\s*\n/)[0].trim();
  if (p.length <= 500) return p;
  const cut = p.lastIndexOf(" ", 497);
  return `${p.slice(0, cut > 0 ? cut : 497)}…`;
};

/**
 * Server-only (getStaticProps). Resolves the post's YouTube embeds with the
 * YouTube Data API so VideoObject gets a real uploadDate and duration. Without
 * YOUTUBE_API_KEY, or if the call fails, videos keep only what the embed markup
 * gives (no uploadDate), so the player renders but no VideoObject is emitted.
 */
export async function getPostVideos(
  html: string | undefined | null
): Promise<{ videos: PostVideo[]; retrySoon: boolean }> {
  const embeds = html ? findYouTubeEmbeds(html) : [];
  if (!embeds.length) return { videos: [], retrySoon: false };
  const key = process.env.YOUTUBE_API_KEY;
  const now = Date.now();
  const fresh = (id: string) => {
    const hit = cache.get(id);
    return Boolean(hit && now - hit.fetchedAt < (hit.video ? CACHE_TTL_MS : NOT_FOUND_TTL_MS));
  };
  const missing = embeds.map((e) => e.youtubeId).filter((id) => !fresh(id));
  let lookupFailed = Boolean(key && missing.length && now < apiPausedUntil);
  if (key && missing.length && now >= apiPausedUntil) {
    for (let i = 0; i < missing.length; i += 50) {
      const batch = missing.slice(i, i + 50);
      try {
        const url =
          `https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails,player&maxWidth=1280` +
          `&id=${batch.join(",")}&key=${encodeURIComponent(key)}`;
        const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        const listed = new Set<string>();
        for (const item of data.items || []) {
          listed.add(item?.id);
          try {
            remember(item.id, fromApi(item), now);
          } catch {
            // A malformed item keeps its previous entry; it shouldn't block the rest.
          }
        }
        // Not returned by a successful call: deleted or private. Stop describing it, and don't
        // spend quota asking again until the entry expires.
        for (const id of batch) if (!listed.has(id)) remember(id, null, now);
      } catch (error) {
        lookupFailed = true;
        // Back off so an outage or exhausted quota costs one request and one warning, not one per post.
        apiPausedUntil = Date.now() + API_PAUSE_MS;
        console.warn("[youtube] metadata lookup failed; pausing lookups for 10 minutes:", String(error));
        break;
      }
    }
  } else if (!key && !warnedNoKey) {
    warnedNoKey = true;
    console.warn("[youtube] YOUTUBE_API_KEY is not set; rendering players without VideoObject.");
  }
  // A stale entry beats no entry: if the refresh failed, keep the last good metadata.
  const videos = embeds.map((e) => cache.get(e.youtubeId)?.video || fallbackVideo(e));
  embeds.forEach((e, i) => {
    if ((e.orientation || videos[i].orientation) !== "portrait" || warnedPortrait.has(e.youtubeId)) return;
    warnedPortrait.add(e.youtubeId);
    console.warn(
      `[youtube] ${e.youtubeId} is a vertical (9:16) video; it plays in the 16:9 player with black bars. ` +
        "Embed a 16:9 version for a full-width player."
    );
  });
  const notReturned = embeds.filter((e) => cache.get(e.youtubeId)?.video === null).map((e) => e.youtubeId);
  for (const id of notReturned) {
    if (warnedNotFound.has(id)) continue;
    warnedNotFound.add(id);
    console.warn(`[youtube] ${id} wasn't returned by the YouTube API (private, scheduled or deleted); its player renders without VideoObject.`);
  }
  return { videos, retrySoon: notReturned.length > 0 || (lookupFailed && videos.some((v) => !v.uploadDate)) };
}

function fromApi(item: any): PostVideo {
  const t = item.snippet?.thumbnails || {};
  const thumb = t.maxres || t.standard || t.high || t.medium || t.default;
  const w = Number(item.player?.embedWidth);
  const h = Number(item.player?.embedHeight);
  const description = firstParagraph(item.snippet?.description || "");
  const duration: string | undefined = item.contentDetails?.duration;
  return {
    youtubeId: item.id,
    title: item.snippet?.title || "",
    ...(description ? { description } : {}),
    ...(item.snippet?.publishedAt ? { uploadDate: item.snippet.publishedAt } : {}),
    ...(duration && /[1-9]/.test(duration) ? { duration } : {}),
    thumbnailUrl: thumb?.url || `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`,
    orientation: w && h && h > w ? "portrait" : "landscape",
    ...(item.snippet?.channelId ? { channelId: item.snippet.channelId } : {}),
  };
}

/** True when the video has everything Google requires for a VideoObject. */
export const hasVideoSchemaFields = (v: PostVideo) => Boolean(v.title && v.thumbnailUrl && v.uploadDate);
