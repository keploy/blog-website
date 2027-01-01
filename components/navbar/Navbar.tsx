"use client";

// Copy of the landing site's navbar (landing repo: components/layout/header.tsx),
// so the blog's top bar is identical to keploy.io's. Differences, all forced by
// the blog being a separate app under /blog:
// - links point at https://keploy.io (config/nav.ts),
// - "Book a call" is a plain link to the booking page (landing opens it through
//   its own booking helper, which isn't part of the blog),
// - the fixed wrapper and read-progress bar live in components/header.tsx.
import Link from "next/link";
import dynamic from "next/dynamic";
import { BOOKING_URL } from "../../lib/constants";
import { Button } from "./button";
import { MobileNav } from "./mobile-nav";
import { GitHubStars } from "./github-stars";
import { Keploy } from "./icons";

// ssr: false as on landing: Radix NavigationMenu's generated ids differ between
// the server and client render, causing a hydration mismatch if SSR'd.
const MainNav = dynamic(() => import("./main-nav").then((mod) => mod.MainNav), {
  ssr: false,
});
const TabletNav = dynamic(() => import("./tablet-nav").then((mod) => mod.TabletNav), {
  ssr: false,
});

export default function Navbar() {
  // [&_button] letter-spacing: buttons inherit the tight tracking, as with landing's newer Tailwind preflight.
  return (
    <div data-testid="navbar" className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8 [&_button]:[letter-spacing:inherit]">
      <header className="flex h-16 items-center justify-between">
        <div className="flex items-center gap-4">
          <Link href="https://keploy.io/" className="flex items-center" aria-label="Keploy home">
            <Keploy.fullLogo className="h-11 w-auto sm:h-12" />
          </Link>
          {/* Full desktop-style nav from lg (1024px) up. */}
          <div className="hidden flex-1 items-center justify-center lg:flex">
            <MainNav />
          </div>
          {/* Compact nav only for the md-lg gap (~768-1023px). */}
          <div className="hidden flex-1 items-center justify-center md:flex lg:hidden">
            <TabletNav />
          </div>
        </div>

        <div className="flex items-center justify-end space-x-2 sm:space-x-3">
          <GitHubStars />
          <Button
            variant="default"
            asChild
            className="group hidden md:flex text-white px-5 md:px-3 xl:px-5 py-2 bg-gradient-to-r from-orange-500 to-red-500 hover:from-red-500 hover:to-orange-500 rounded-full shadow-lg hover:shadow-xl transition-all duration-300 ease-in-out items-center justify-center relative overflow-hidden"
          >
            <a href={BOOKING_URL} target="_blank" rel="noopener noreferrer" data-cta="book_call" data-cta-placement="nav">
              Book a call
              <div className="absolute inset-0 -translate-x-full group-hover:translate-x-full transition-transform duration-700 bg-gradient-to-r from-transparent via-white/30 to-transparent" />
            </a>
          </Button>
          <Button
            variant="outline"
            asChild
            className="hidden lg:flex px-5 lg:px-3 xl:px-5 py-2 rounded-full border border-indigo-700 font-semibold text-indigo-900 shadow-md transition-all duration-300 ease-in-out hover:border-indigo-900 hover:bg-indigo-800 hover:text-white hover:shadow-lg items-center justify-center"
          >
            <Link href="https://app.keploy.io/" target="_blank" rel="noopener noreferrer" data-cta="signin" data-cta-placement="nav_signin">
              Sign In
            </Link>
          </Button>
          <MobileNav />
        </div>
      </header>
    </div>
  );
}
