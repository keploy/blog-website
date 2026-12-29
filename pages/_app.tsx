import { AppProps } from 'next/app';
import localFont from 'next/font/local';
import '../styles/index.css';
import Router from "next/router";
import Script from 'next/script';

import { useEffect, useState } from "react";
import dynamic from 'next/dynamic'
import { trackAiReferral } from '@/utils/aiReferralTracker';
import { ANNOUNCEMENT_ENABLED } from '../components/announcementConfig';
import LinkedInInsightScript from '../components/LinkedInInsightScript';
import KeployUICapture from '../components/KeployUICapture';
import CookieBanner from '../components/CookieBanner';
import { useCategoryConsent } from '../hooks/useCookieConsent';
// Lazy + client-only: the bar is a non-critical global widget (often disabled
// via ANNOUNCEMENT_ENABLED). Code-splitting it keeps Marquee + lucide icons out
// of the shared _app bundle, and gating the render on ANNOUNCEMENT_ENABLED (a
// flag from a Marquee-free module) means the chunk is never even fetched while
// the bar is off. Safe because --announcement-h defaults to 0px in
// styles/index.css, so offsets are correct before this chunk loads.
const Announcements = dynamic(
  () => import('../components/Announcements').then((m) => m.Announcements),
  { ssr: false }
);

// Self-hosted variable WOFF2 files (latin subset, SIL OFL 1.1; see
// styles/fonts/LICENSE.txt) avoid build-time fetches to Google Fonts.
const baloo2 = localFont({
  src: [
    {
      path: '../styles/fonts/baloo-2-latin.woff2',
      weight: '400 800',
      style: 'normal',
    },
  ],
  variable: '--font-baloo',
  display: 'swap',
  fallback: ['sans-serif'],
});

const dmSans = localFont({
  src: [
    {
      path: '../styles/fonts/dm-sans-latin-normal.woff2',
      weight: '400 800',
      style: 'normal',
    },
    {
      path: '../styles/fonts/dm-sans-latin-italic.woff2',
      weight: '400 800',
      style: 'italic',
    },
  ],
  variable: '--font-dm-sans',
  display: 'swap',
  fallback: ['sans-serif'],
});

const lexend = localFont({
  src: [
    {
      path: '../styles/fonts/lexend-latin.woff2',
      weight: '500 800',
      style: 'normal',
    },
  ],
  variable: '--font-lexend',
  display: 'swap',
  fallback: ['sans-serif'],
  // Lexend is used only by the InlinePromoCard, which is dynamically imported
  // deep in the article body (below the fold). Don't preload it — that would
  // put its font files on the critical path on post pages for content the user
  // hasn't scrolled to yet. It still loads on demand (display:swap) when the
  // card renders. No effect on routes that don't use the card.
  preload: false,
});

const PageLoader = dynamic(() => import('../components/PageLoader'), {
  ssr: false,
})

function MyApp({ Component, pageProps }: AppProps) {
  const [loading, setLoading] = useState(false);
  const analyticsAllowed = useCategoryConsent("analytics");
  useEffect(() => {
    // Used for page transition
    const startLoader = () => {
      setLoading(true);
    };
    const stopLoader = () => {
      setLoading(false);
    };
    Router.events.on("routeChangeStart", startLoader);
    Router.events.on("routeChangeComplete", stopLoader);
    Router.events.on("routeChangeError", stopLoader);
    return () => {
      Router.events.off("routeChangeStart", startLoader);
      Router.events.off("routeChangeComplete", stopLoader);
      Router.events.off("routeChangeError", stopLoader);
    };
  }, []);

  useEffect(() => {
    if (!analyticsAllowed) return;
    // Track AI referral only on initial landing when analytics consent is granted —
    // document.referrer doesn't change on SPA navigations, so re-firing would duplicate events.
    trackAiReferral();
  }, [analyticsAllowed]);

  return (
    <div className={`${baloo2.variable} ${dmSans.variable} ${lexend.variable}`}>
      {/* Also expose the font variables at :root so nodes portaled into
          document.body (TOC/keyword tooltips) inherit them — CSS variables
          inherit down the DOM tree, not the React tree, so the wrapper div
          above doesn't reach portals living outside it. */}
      <style jsx global>{`
        :root {
          --font-baloo: ${baloo2.style.fontFamily};
          --font-dm-sans: ${dmSans.style.fontFamily};
          --font-lexend: ${lexend.style.fontFamily};
        }
      `}</style>
      {analyticsAllowed && (
        <Script
          id="keploy-telemetry-sdk"
          src="https://telemetry.keploy.io/sessions/sdk.js"
          data-endpoint="https://telemetry.keploy.io/sessions/collect"
          data-source="blog"
          strategy="lazyOnload"
        />
      )}
      {/* LinkedIn Insight Tag: retargeting audiences for the Keploy ad account.
          Same partner id as keploy.io and /docs; see the component for why. */}
      <LinkedInInsightScript />
      {/* Keploy's own UI capture of the blog, off unless configured. */}
      <KeployUICapture />
      {ANNOUNCEMENT_ENABLED && <Announcements />}
      {loading ? <PageLoader /> : <Component {...pageProps} />}
      <CookieBanner />
    </div>
  );
}

export default MyApp
