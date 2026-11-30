import { useEffect, useRef, useState } from "react";
import type { BlogVideo as BlogVideoData } from "../config/blog-videos";

// Poster + link until clicked: no YouTube iframe or player script loads with the page.
export default function BlogVideo({ video }: { video: BlogVideoData }) {
  const [playing, setPlaying] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  // The focused poster link unmounts on play; hand focus to the player instead of <body>.
  useEffect(() => {
    if (playing) iframeRef.current?.focus({ preventScroll: true });
  }, [playing]);
  const portrait = video.orientation === "portrait";
  const embedUrl = `https://www.youtube-nocookie.com/embed/${video.youtubeId}?autoplay=1&playsinline=1&rel=0`;

  return (
    <figure
      data-testid="blog-video"
      className={`mx-auto my-8 w-full ${portrait ? "max-w-[360px]" : ""}`}
    >
      <div
        className={`relative w-full overflow-hidden rounded-lg bg-black ${
          portrait ? "aspect-[9/16]" : "aspect-video"
        }`}
      >
        {playing ? (
          <iframe
            ref={iframeRef}
            src={embedUrl}
            title={video.title}
            allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            className="absolute inset-0 h-full w-full border-0"
          />
        ) : (
          <a
            href={`https://www.youtube.com/watch?v=${video.youtubeId}`}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
              e.preventDefault();
              setPlaying(true);
            }}
            aria-label={`Play video: ${video.title}`}
            className="group absolute inset-0 block"
          >
            <img
              src={video.thumbnailUrl}
              alt=""
              width={480}
              height={360}
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover"
            />
            <span
              aria-hidden="true"
              className="absolute left-1/2 top-1/2 flex h-16 w-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-orange-500 shadow-lg transition-transform duration-150 group-hover:scale-110"
            >
              <svg viewBox="0 0 24 24" className="ml-1 h-7 w-7 fill-white">
                <path d="M8 5v14l11-7z" />
              </svg>
            </span>
          </a>
        )}
      </div>
      <figcaption className="text-center text-sm text-gray-600">{video.title}</figcaption>
      {video.transcript && (
        <details className="mt-4 rounded-lg border border-gray-200 px-4 py-3">
          <summary className="cursor-pointer text-sm font-medium text-gray-800">Video transcript</summary>
          <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-gray-700">{video.transcript}</p>
        </details>
      )}
    </figure>
  );
}
