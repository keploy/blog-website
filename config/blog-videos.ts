export interface BlogVideoConfig {
  blogSlug: string;
  /** The 11-character id from the YouTube URL. */
  youtubeId: string;
  title: string;
  description: string;
  /** ISO 8601 with timezone, the date the video went live on YouTube, e.g. "2026-11-28T10:00:00+05:30". */
  uploadDate: string;
  /** ISO 8601 duration, e.g. "PT45S" or "PT2M10S". */
  duration: string;
  /** "portrait" for 9:16 shorts. Defaults to "landscape" (16:9). */
  orientation?: "landscape" | "portrait";
  /**
   * Poster image. Defaults to the YouTube hqdefault thumbnail. Must be on i.ytimg.com,
   * wp.keploy.io or keploy.io, the hosts both CSPs (keploy.io and vercel.json) allow.
   */
  thumbnailUrl?: string;
  /** Plain text. Rendered on the page and emitted as VideoObject.transcript. */
  transcript?: string;
}

export type BlogVideo = BlogVideoConfig & { thumbnailUrl: string };

export const blogVideos: BlogVideoConfig[] = [];

/** Server-only: call from getStaticProps so the config never ships in the client bundle. */
export function getBlogVideoForSlug(slug: string): BlogVideo | null {
  const video = blogVideos.find((v) => v.blogSlug === slug);
  if (!video) return null;
  return {
    ...video,
    thumbnailUrl: video.thumbnailUrl || `https://i.ytimg.com/vi/${video.youtubeId}/hqdefault.jpg`,
  };
}
