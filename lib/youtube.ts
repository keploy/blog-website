export interface PostVideo {
  youtubeId: string;
  title: string;
  description?: string;
  /** ISO 8601, from the YouTube Data API. Missing when the API was unavailable. */
  uploadDate?: string;
  /** ISO 8601 duration, from the YouTube Data API. */
  duration?: string;
  thumbnailUrl: string;
  orientation: "landscape" | "portrait";
}

interface EmbedMatch {
  youtubeId: string;
  /** Orientation implied by the WordPress markup (aspect class or iframe size). */
  orientation?: PostVideo["orientation"];
  /** Fallback title from the iframe's title attribute. */
  title?: string;
  /** Caption HTML the writer added to the embed block. */
  caption?: string;
}

const NOT_VIDEO_IDS = new Set(["videoseries", "live_stream"]);
const ID_IN_URL =
  /(?:youtube(?:-nocookie)?\.com\/(?:embed\/|shorts\/|live\/|watch\?(?:[^"'\s<>]*?&(?:amp;)?)?v=)|youtu\.be\/)([\w-]{11})(?![\w-])/i;
// A WordPress embed block (resolved iframe or unresolved URL), or a bare YouTube iframe.
const EMBED_REGEX = /<figure\b[^>]*>[\s\S]*?<\/figure>|<iframe\b[^>]*>\s*<\/iframe>/gi;

const attr = (tag: string, name: string) =>
  tag.match(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i"))?.slice(2).find((v) => v !== undefined);

const decode = (s: string) =>
  s
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

export const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

function parseEmbed(markup: string): EmbedMatch | null {
  if (markup.toLowerCase().startsWith("<figure")) {
    const open = markup.match(/^<figure\b[^>]*>/i)![0];
    const classes = ` ${attr(open, "class") || ""} `;
    if (!/\swp-block-embed\s/.test(classes) || !/\sis-provider-youtube\s/.test(classes)) return null;
    const id = markup.match(ID_IN_URL)?.[1];
    if (!id || NOT_VIDEO_IDS.has(id)) return null;
    const iframe = markup.match(/<iframe\b[^>]*>/i)?.[0];
    const caption = markup.match(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i)?.[1].trim();
    const aspect = classes.match(/\swp-embed-aspect-(\d+)-(\d+)\s/);
    return {
      youtubeId: id,
      orientation: aspect ? (Number(aspect[2]) > Number(aspect[1]) ? "portrait" : "landscape") : iframe ? sizeOrientation(iframe) : undefined,
      title: iframe ? attr(iframe, "title") : undefined,
      caption: caption || undefined,
    };
  }
  const src = attr(markup, "src") || "";
  const id = /^(?:https?:)?\/\/(?:www\.)?youtube(?:-nocookie)?\.com\/embed\//i.test(src) ? src.match(ID_IN_URL)?.[1] : undefined;
  if (!id || NOT_VIDEO_IDS.has(id)) return null;
  return { youtubeId: id, orientation: sizeOrientation(markup), title: attr(markup, "title") };
}

function sizeOrientation(iframe: string): PostVideo["orientation"] | undefined {
  const w = Number(attr(iframe, "width"));
  const h = Number(attr(iframe, "height"));
  if (!w || !h) return undefined;
  return h > w ? "portrait" : "landscape";
}

/** YouTube embeds in post HTML, in order, first occurrence of each id. */
export function findYouTubeEmbeds(html: string): EmbedMatch[] {
  const seen = new Set<string>();
  const out: EmbedMatch[] = [];
  for (const markup of html.match(EMBED_REGEX) || []) {
    const embed = parseEmbed(markup);
    if (embed && !seen.has(embed.youtubeId)) {
      seen.add(embed.youtubeId);
      out.push(embed);
    }
  }
  return out;
}

export function fallbackVideo(embed: EmbedMatch): PostVideo {
  return {
    youtubeId: embed.youtubeId,
    title: embed.title ? decode(embed.title) : "",
    thumbnailUrl: `https://i.ytimg.com/vi/${embed.youtubeId}/hqdefault.jpg`,
    orientation: embed.orientation || "landscape",
  };
}

/** Click-to-load player: a poster and a real watch link; post-body swaps in the iframe on click. */
export function renderVideoFacade(video: PostVideo, caption?: string): string {
  const title = video.title || "YouTube video";
  const label = escapeHtml(title);
  const portrait = video.orientation === "portrait";
  return (
    `<figure class="blog-video${portrait ? " blog-video--portrait" : ""}" data-testid="blog-video">` +
    `<div class="blog-video__frame">` +
    `<a class="blog-video__play" href="https://www.youtube.com/watch?v=${video.youtubeId}" data-video-id="${video.youtubeId}" data-video-title="${label}" aria-label="Play video: ${label}">` +
    `<img src="${escapeHtml(video.thumbnailUrl)}" alt="" width="${portrait ? 720 : 1280}" height="${portrait ? 1280 : 720}" loading="lazy" decoding="async">` +
    `<span class="blog-video__icon" aria-hidden="true"></span>` +
    `</a></div>` +
    `<figcaption>${caption ?? label}</figcaption>` +
    `</figure>`
  );
}

/** Replaces every YouTube embed in the post HTML with the click-to-load player. */
export function replaceYouTubeEmbeds(html: string, videos: PostVideo[]): string {
  const byId = new Map(videos.map((v) => [v.youtubeId, v]));
  return html.replace(EMBED_REGEX, (markup) => {
    const embed = parseEmbed(markup);
    if (!embed) return markup;
    return renderVideoFacade(byId.get(embed.youtubeId) || fallbackVideo(embed), embed.caption);
  });
}

const cache = new Map<string, PostVideo>();

const firstParagraph = (text: string) => {
  const p = text.split(/\n\s*\n/)[0].trim();
  return p.length > 500 ? `${p.slice(0, p.lastIndexOf(" ", 497))}…` : p;
};

/**
 * Server-only (getStaticProps). Resolves the post's YouTube embeds with the
 * YouTube Data API so VideoObject gets a real uploadDate and duration. Without
 * YOUTUBE_API_KEY, or if the call fails, videos keep only what the embed markup
 * gives (no uploadDate), so the player renders but no VideoObject is emitted.
 */
export async function getPostVideos(html: string | undefined | null): Promise<PostVideo[]> {
  const embeds = html ? findYouTubeEmbeds(html) : [];
  if (!embeds.length) return [];
  const key = process.env.YOUTUBE_API_KEY;
  const missing = embeds.map((e) => e.youtubeId).filter((id) => !cache.has(id));
  if (key && missing.length) {
    try {
      const url =
        `https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails,player&maxWidth=1280` +
        `&id=${missing.join(",")}&key=${encodeURIComponent(key)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      for (const item of data.items || []) cache.set(item.id, fromApi(item));
    } catch (error) {
      console.warn("[youtube] metadata lookup failed, rendering players without VideoObject:", String(error));
    }
  } else if (!key) {
    console.warn("[youtube] YOUTUBE_API_KEY is not set; rendering players without VideoObject.");
  }
  return embeds.map((e) => cache.get(e.youtubeId) || fallbackVideo(e));
}

function fromApi(item: any): PostVideo {
  const t = item.snippet?.thumbnails || {};
  const thumb = t.maxres || t.standard || t.high || t.medium || t.default;
  const w = Number(item.player?.embedWidth);
  const h = Number(item.player?.embedHeight);
  const description = firstParagraph(item.snippet?.description || "");
  return {
    youtubeId: item.id,
    title: item.snippet?.title || "",
    ...(description ? { description } : {}),
    ...(item.snippet?.publishedAt ? { uploadDate: item.snippet.publishedAt } : {}),
    ...(item.contentDetails?.duration ? { duration: item.contentDetails.duration } : {}),
    thumbnailUrl: thumb?.url || `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`,
    orientation: w && h && h > w ? "portrait" : "landscape",
  };
}

/** True when the video has everything Google requires for a VideoObject. */
export const hasVideoSchemaFields = (v: PostVideo) => Boolean(v.title && v.thumbnailUrl && v.uploadDate);
