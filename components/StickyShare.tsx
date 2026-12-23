import { useEffect, useState } from "react";
import ShareButtons from "./SocialShare";

const FALLBACK_HEADER_HEIGHT = 56;

/**
 * Compact share bar for the single-column reading layout (< xl), where the
 * right sidebar sits after the article instead of beside it. It renders at the
 * bottom of the post banner and sticks just below the fixed header while the
 * reader scrolls, mirroring the sticky TOC/sidebar behaviour on desktop.
 *
 * It lives inside the article column, so it never covers the TOC or the
 * sidebar; `xl:hidden` hands over to the sticky sidebar share on wide screens.
 */
export default function StickyShare() {
  const [headerHeight, setHeaderHeight] = useState<number | null>(null);

  // The fixed header's height changes with the breakpoint and when the
  // announcement bar is dismissed, so measure it instead of hardcoding the
  // 5rem/6rem offsets the desktop sticky columns use.
  useEffect(() => {
    const header = document.querySelector("header");
    if (!header) return;

    const sync = () =>
      setHeaderHeight(Math.ceil(header.getBoundingClientRect().height));
    sync();

    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", sync);
      return () => window.removeEventListener("resize", sync);
    }
    const observer = new ResizeObserver(sync);
    observer.observe(header);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      data-testid="sticky-share"
      className="xl:hidden sticky z-20 mb-5 -mx-4 sm:-mx-6 px-4 sm:px-6"
      style={{
        top: `calc(var(--announcement-h, 0px) + ${
          headerHeight ?? FALLBACK_HEADER_HEIGHT
        }px)`,
      }}
    >
      <div className="flex items-center justify-between gap-3 rounded-full border border-gray-200 bg-white/95 px-3 py-1.5 shadow-sm backdrop-blur">
        <span className="pl-1 text-xs font-semibold uppercase tracking-wider text-gray-500">
          Share
        </span>
        <ShareButtons size="sm" />
      </div>
    </div>
  );
}
