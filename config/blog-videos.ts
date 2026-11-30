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
  /** Poster image. Defaults to the YouTube hqdefault thumbnail. */
  thumbnailUrl?: string;
  /** Plain text. Rendered on the page and emitted as VideoObject.transcript. */
  transcript?: string;
}

export const blogVideos: BlogVideoConfig[] = [];

export function getBlogVideoForSlug(slug: string): BlogVideoConfig | null {
  return blogVideos.find((v) => v.blogSlug === slug) ?? null;
}

export function getBlogVideoThumbnail(video: BlogVideoConfig): string {
  return video.thumbnailUrl || `https://i.ytimg.com/vi/${video.youtubeId}/hqdefault.jpg`;
}
