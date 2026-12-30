import { REVALIDATE_CONTENT } from "./isr";
import { fallbackVideo, findYouTubeEmbeds, type PostVideo } from "./youtube";

// Server-only: getStaticProps resolves YouTube metadata here, so none of this ships to the browser.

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
const warnedMalformed = new Set<string>();
const inFlight = new Map<string, Promise<boolean>>();
// Window after a post change in which a video the API doesn't return gets an early retry.
const RECENT_POST_MS = 48 * 60 * 60 * 1000;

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
 *
 * `retrySoon` asks the page for an early revalidate: after a failed lookup, or
 * when the API didn't return a video and the post changed in the last 48h (a
 * scheduled video going live with the post). A long-dead embed doesn't keep it.
 */
export async function getPostVideos(
  html: string | undefined | null,
  options: { modified?: string | null } = {}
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
    // Posts rendered in parallel (next build) share one request per video instead of each asking.
    const shared = missing.filter((id) => inFlight.has(id)).map((id) => inFlight.get(id)!);
    const toFetch = missing.filter((id) => !inFlight.has(id));
    if (toFetch.length) {
      const run = fetchVideos(toFetch, key, now);
      toFetch.forEach((id) => inFlight.set(id, run));
      shared.push(run.finally(() => toFetch.forEach((id) => inFlight.delete(id))));
    }
    lookupFailed = (await Promise.all(shared)).some(Boolean);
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
  const modifiedAt = options.modified ? Date.parse(options.modified) : NaN;
  const recentlyChanged = !Number.isNaN(modifiedAt) && now - modifiedAt < RECENT_POST_MS;
  return {
    videos,
    retrySoon: (lookupFailed && videos.some((v) => !v.uploadDate)) || (notReturned.length > 0 && recentlyChanged),
  };
}

/** One videos.list round for `ids`, in batches of 50. Resolves true when any part failed. */
async function fetchVideos(ids: string[], key: string, now: number): Promise<boolean> {
  let failed = false;
  for (let i = 0; i < ids.length; i += 50) {
    const batch = ids.slice(i, i + 50);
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
          // Unreadable item: keep any previous entry and count it as a failed lookup (early retry).
          failed = true;
          if (!warnedMalformed.has(item?.id)) {
            warnedMalformed.add(item?.id);
            console.warn(`[youtube] couldn't read the API data for ${item?.id}; rendering its player without VideoObject.`);
          }
        }
      }
      // Not returned by a successful call: deleted or private. Stop describing it, and don't
      // spend quota asking again until the entry expires.
      for (const id of batch) if (!listed.has(id)) remember(id, null, now);
    } catch (error) {
      failed = true;
      // Back off so an outage or exhausted quota costs one request and one warning, not one per post.
      apiPausedUntil = Date.now() + API_PAUSE_MS;
      console.warn("[youtube] metadata lookup failed; pausing lookups for 10 minutes:", String(error));
      break;
    }
  }
  return failed;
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
