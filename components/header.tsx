"use client";

import { SpringValue, animated } from "@react-spring/web";
import { useRouter } from "next/router";
import { cn } from "../lib/utils/utils";
import { useHeaderScroll } from "../hooks/useHeaderScroll";
import Navbar from "./navbar/Navbar";

export default function Header({
  readProgress,
}: {
  readProgress?: SpringValue<number>;
}) {
  const scrolled = useHeaderScroll();
  const router = useRouter();
  const isBlogReadingPage =
    router.pathname === "/technology/[slug]" ||
    router.pathname === "/community/[slug]";

  return (
    <div className="h-28 md:h-32">
      <header
        className={cn(
          // Same wrapper as the landing navbar (fixed, fills in on scroll; z-30 kept for the blog's own overlays), in
          // landing's DM Sans with tight tracking.
          "fixed left-0 right-0 z-30 w-full tracking-[-0.01em] antialiased transition-colors duration-300 border-none",
          // landing's bg-background is hsl(0 0% 97%); the blog's token is white.
          isBlogReadingPage || scrolled ? "bg-[hsl(0_0%_97%)] ease-in-out" : "bg-transparent",
          scrolled && !readProgress && "shadow-sm"
        )}
        style={{ top: "var(--announcement-h, 0px)", fontFamily: "var(--font-dm-sans), sans-serif" }}
      >
        <Navbar />
        {readProgress && (
          <div className="relative h-1">
            <animated.div
              className="h-full rounded-r-full bg-gradient-to-r from-orange-500 to-yellow-500"
              style={{ width: readProgress.to((v) => v + "%") }}
            />
            <div className="absolute top-0 w-full h-full bg-gray-300 -z-10" />
          </div>
        )}
      </header>
    </div>
  );
}
