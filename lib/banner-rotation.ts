import { S3_ASSET_BASE } from "./constants";

// Shared state for the sidebar ad banner's impression tracking.
//
// The sidebar renders TWICE per page (post-body.tsx: a wide-desktop ≥1440px
// copy and a sub-1440px copy), so two SidebarAdBanner instances mount for one
// page view. If each picked its own banner and kept its own "impression fired"
// latch, resizing across the 1440px breakpoint would mount the previously
// display:none instance, load its lazy image, and fire a SECOND impression for
// a DIFFERENT banner_id — inflating the denominator and understating CTR for
// both banners off a single page view.
//
// Keeping the pick and the latch here (module scope, keyed per page view) makes
// both instances agree on ONE banner and fire exactly ONE impression per page.

export type Banner = {
  /** Sent to GA as banner_id and to Clarity: name it after the headline, and never reuse or rename a live one. */
  id: string;
  src: string;
  btnBg: string;
  btnText: string;
  btnCenter: string;
  /** Button label drawn over the artwork's empty bottom band. */
  cta: string;
  /** Alt text: the words painted in the artwork, so screen readers get them too. */
  alt: string;
};


// Random rotation for aggregate per-banner CTR — NOT a per-user/per-session A/B
// test. A reader can see different banners on consecutive articles; the pick is
// per page view (never the one just shown), so don't read the dashboard as an
// A/B conclusion about users.
export const AD_BANNERS: Banner[] = [
  // Sales banners (Dec 2026); they replaced the four S3 stats banners. Each S3 file is named after its id.
  { id: "blog_sidebar_competitors_stopped_writing_tests", src: `${S3_ASSET_BASE}/images/blog-sidebar-competitors-stopped-writing-tests.webp`, btnBg: "#ED5D0F", btnText: "#ffffff", btnCenter: "88.5%", cta: "Automate my tests →", alt: "Your competitors stopped writing tests by hand. Have you?" },
  { id: "blog_sidebar_ship_friday_sleep_friday", src: `${S3_ASSET_BASE}/images/blog-sidebar-ship-friday-sleep-friday.webp`, btnBg: "#ffffff", btnText: "#ED5D0F", btnCenter: "88.5%", cta: "Start free →", alt: "Ship on Friday. Sleep on Friday. Tests from real traffic, zero code." },
  { id: "blog_sidebar_bugs_hate_this_bunny", src: `${S3_ASSET_BASE}/images/blog-sidebar-bugs-hate-this-bunny.webp`, btnBg: "#ED5D0F", btnText: "#ffffff", btnCenter: "88.5%", cta: "Catch my bugs →", alt: "Bugs hate this bunny. Catch them before your users do." },
  { id: "blog_sidebar_everyone_shipping_faster", src: `${S3_ASSET_BASE}/images/blog-sidebar-everyone-shipping-faster.webp`, btnBg: "#ED5D0F", btnText: "#ffffff", btnCenter: "88.5%", cta: "Catch up →", alt: "Everyone's shipping faster. Except you?" },
  { id: "blog_sidebar_stop_writing_tests_record_them", src: `${S3_ASSET_BASE}/images/blog-sidebar-stop-writing-tests-record-them.webp`, btnBg: "#ED5D0F", btnText: "#ffffff", btnCenter: "88.5%", cta: "Start recording free →", alt: "Stop writing tests by hand. Record them. Real traffic in, tests and mocks out. 300M+ mocks generated. Free." },
];

// Module-scoped mutable state. Safe ONLY because the sidebar is imported with
// dynamic(..., { ssr: false }) — it runs client-side, one module instance per
// tab. If BlogSidebar is ever server-rendered, this pick + latch would be shared
// across concurrent requests; move it into request/component scope first.
let pageKey: string | null = null;
let picked: Banner | null = null;
let impressionFired = false;

// Remembers the last banner in this tab so a refresh never shows it again.
// Holds only a banner id, and the browser drops it when the tab closes.
const LAST_BANNER_KEY = "keploy_blog_last_banner";

function readLastBannerId(): string | null {
  try {
    return window.sessionStorage.getItem(LAST_BANNER_KEY);
  } catch {
    return picked?.id ?? null; // storage blocked: still no repeat between posts
  }
}

function saveLastBannerId(id: string): void {
  try {
    window.sessionStorage.setItem(LAST_BANNER_KEY, id);
  } catch {
    // Storage blocked: a refresh may repeat a banner, nothing else changes.
  }
}

// Pick the banner for this page view. Idempotent per key: the first caller picks
// and re-arms the impression latch; every later caller for the SAME key (the
// second sidebar instance, an effect re-run) gets the identical banner. A new
// key (SPA nav to another post) re-picks, never the banner just shown, and re-arms.
export function pickBannerForPage(key: string, rand: () => number = Math.random): Banner {
  if (pageKey !== key || !picked) {
    pageKey = key;
    const lastId = readLastBannerId();
    const choices = AD_BANNERS.filter((b) => b.id !== lastId);
    picked = choices[Math.floor(rand() * choices.length)];
    saveLastBannerId(picked.id);
    impressionFired = false;
  }
  return picked;
}

export function hasFiredImpression(): boolean {
  return impressionFired;
}

// Claim the single impression for this page view. Returns true exactly once
// (the caller that should actually send the event); every later call — the other
// instance, or a re-intersection — returns false and must NOT send.
//
// The latch is set here, BEFORE the event is confirmed sent. Deliberate: if
// trackBannerImpression's analytics-ready poll times out (~20s, IMPRESSION_
// READY_TRIES) the impression is dropped with no retry. That's the accepted
// trade — latching only on a confirmed send would let the second sidebar
// instance win the race and re-open the double-count this module exists to close.
export function claimImpression(): boolean {
  if (impressionFired) return false;
  impressionFired = true;
  return true;
}

// Test-only: reset module state between cases.
export function __resetBannerRotation(): void {
  pageKey = null;
  picked = null;
  impressionFired = false;
}
