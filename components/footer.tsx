import { Fragment, useState } from "react";
import Image from "next/image";
import { ArrowRight, MapPin } from "lucide-react";
import logo from "../public/images/keploy-logo.svg";
import { SiOpenai, SiClaude, SiPerplexity } from "./ui/brand-icons";
import { applyDoNotSellOrShare, OPEN_COOKIE_PREFERENCES_EVENT } from "../lib/cookie-consent";
import {
  megaColumnsDocs,
  legalLinks,
  socialLinks,
  complianceBadges,
  contactInquiries,
  footerSettings,
  type FooterColumn,
} from "../config/footer";

/** Absolute URLs open in a new tab; internal routes navigate in place. */
const isExternal = (href: string) => /^https?:\/\//.test(href);

/** Root-relative links belong to the landing site, not the blog's /blog basePath. */
const toLandingUrl = (href: string) => (href.startsWith("/") ? `https://keploy.io${href}` : href);

/* AI summary — deep-links that open a detailed prompt about Keploy inside an
 * AI assistant (ChatGPT / Claude / Perplexity / Google AI). */
const AI_PROMPT = encodeURIComponent(
  [
    "I'm evaluating Keploy (https://keploy.io), an open-source testing platform for developers and QA teams.",
    "Explain what Keploy does and the core problems it solves.",
    "Cover its main capabilities: recording real API traffic and replaying it as reliable test cases, automatically generating tests along with data mocks and stubs, unit test generation, and API, integration and contract testing, including low-level traffic capture using eBPF.",
    "Describe how it fits into CI/CD pipelines, the programming languages and frameworks it supports, and how it helps teams raise test coverage with far less manual effort.",
    "Finally, tell me who should use Keploy and how it compares to traditional API testing and mocking tools.",
  ].join(" "),
);

const aiTools: { name: string; href: string; color: string; icon: React.ReactNode }[] = [
  {
    name: "Open in ChatGPT",
    href: `https://chatgpt.com/?q=${AI_PROMPT}`,
    color: "#000000",
    icon: <SiOpenai className="h-[18px] w-[18px]" aria-hidden="true" />,
  },
  {
    name: "Open in Claude",
    href: `https://claude.ai/new?q=${AI_PROMPT}`,
    color: "#D97757",
    icon: <SiClaude className="h-[18px] w-[18px]" aria-hidden="true" />,
  },
  {
    name: "Open in Perplexity",
    href: `https://www.perplexity.ai/search?q=${AI_PROMPT}`,
    color: "#1FB8CD",
    icon: <SiPerplexity className="h-[18px] w-[18px]" aria-hidden="true" />,
  },
  {
    name: "Open in Google AI",
    // Google AI Mode search (udm=50), not the Gemini app — keeps the Gemini
    // sparkle mark but opens Google's AI overview for the prompt.
    href: `https://www.google.com/search?udm=50&aep=11&q=${AI_PROMPT}`,
    color: "#8E75B2",
    icon: (
      <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" aria-hidden="true">
        <defs>
          <linearGradient id="keploy-gemini-gradient" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#4796E3" />
            <stop offset="50%" stopColor="#9177C7" />
            <stop offset="100%" stopColor="#D96570" />
          </linearGradient>
        </defs>
        <path
          fill="url(#keploy-gemini-gradient)"
          d="M11.04 19.32Q12 21.51 12 24q0-2.49.93-4.68.96-2.19 2.58-3.81t3.81-2.55Q21.51 12 24 12q-2.49 0-4.68-.93a12.3 12.3 0 0 1-3.81-2.58 12.3 12.3 0 0 1-2.58-3.81Q12 2.49 12 0q0 2.49-.96 4.68-.93 2.19-2.55 3.81a12.3 12.3 0 0 1-3.81 2.58Q2.49 12 0 12q2.49 0 4.68.96 2.19.93 3.81 2.55t2.55 3.81"
        />
      </svg>
    ),
  },
];

function AiToolIcons() {
  return (
    <div className="flex items-center gap-1.5">
      {aiTools.map((tool) => (
        <a
          key={tool.name}
          href={tool.href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={tool.name}
          title={tool.name}
          style={{ color: tool.color }}
          className="flex h-8 w-8 items-center justify-center rounded-lg opacity-70 transition-all duration-200 hover:-translate-y-0.5 hover:bg-gray-100/70 hover:opacity-100"
        >
          {tool.icon}
        </a>
      ))}
    </div>
  );
}

/** A utility group: a small uppercase label above its icon/badge content. */
function UtilityGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-600">{label}</p>
      <div className="mt-3">{children}</div>
    </div>
  );
}

function Socials() {
  return (
    <div className="flex items-center gap-2">
      {socialLinks.map((social) => {
        const Icon = social.icon;
        return (
          <a
            key={social.name}
            href={social.href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={social.name}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-gray-300 text-gray-700 transition-all duration-200 hover:-translate-y-0.5 hover:border-orange-400 hover:bg-orange-50 hover:text-orange-600"
          >
            <Icon className="h-[18px] w-[18px]" />
          </a>
        );
      })}
    </div>
  );
}

function ComplianceBadges() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      {complianceBadges.map((badge) => (
        <div
          key={badge.label}
          className="relative h-9 w-14 transition-transform duration-200 hover:scale-105"
          title={badge.label}
        >
          <Image
            src={badge.src}
            alt={badge.label}
            fill
            className="object-contain"
            sizes="56px"
            loading="lazy"
          />
        </div>
      ))}
    </div>
  );
}

function TrustCenterLink() {
  return (
    <a
      href={footerSettings.trustCenterUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="group inline-flex items-center gap-1 whitespace-nowrap text-[0.975rem] font-bold text-orange-500 transition-colors hover:text-orange-600"
    >
      Trust Center
      <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
    </a>
  );
}

// A title ending in an arrow ("View all →") is an exit link: LinkColumn renders
// it with an ArrowRight icon instead of printing the glyph.
const isArrowTitle = (title: string) => title.trim().endsWith("→");
const stripArrow = (title: string) => title.replace(/→/g, "").trim();

function LinkColumn({ column }: { column: FooterColumn }) {
  return (
    <div>
      <h3 className="text-base font-semibold text-gray-900">{column.title}</h3>
      <ul className="mt-4 space-y-2.5">
        {column.links.map((link) => {
          const external = link.external ?? isExternal(link.href);
          const isArrowLink = isArrowTitle(link.title);
          const linkProps = external
            ? { target: "_blank", rel: "noopener noreferrer" as const }
            : {};

          if (isArrowLink) {
            return (
              <li key={link.title}>
                <a
                  href={toLandingUrl(link.href)}
                  {...linkProps}
                  className="group/va inline-flex items-center gap-1 whitespace-nowrap text-[13px] font-semibold text-orange-700 transition-colors hover:text-orange-800"
                >
                  {stripArrow(link.title)}
                  <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover/va:translate-x-1" />
                </a>
              </li>
            );
          }

          return (
            <li key={link.title}>
              <a
                href={toLandingUrl(link.href)}
                {...linkProps}
                className="relative inline-block text-[13px] text-gray-600 transition-colors after:absolute after:-bottom-0.5 after:left-0 after:h-px after:w-0 after:bg-current after:transition-[width] after:duration-200 hover:text-orange-600 hover:after:w-full"
              >
                {link.title}
              </a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * Site-wide footer. Brand strip + utility row on a soft warm panel (over
 * hero-style orange/violet glows), a full-width column grid covering every
 * page, and a legal bottom bar.
 */
export default function Footer() {
  const [dnssConfirmed, setDnssConfirmed] = useState(false);

  const handleDoNotSellOrShare = async () => {
    const { wasMarketingAllowed } = await applyDoNotSellOrShare();
    setDnssConfirmed(true);
    if (wasMarketingAllowed && typeof window !== "undefined") {
      window.location.reload();
    }
  };

  return (
    <footer
      data-testid="site-footer"
      className="relative overflow-hidden border-t border-gray-200 bg-white tracking-[-0.01em] antialiased"
      style={{ fontFamily: "var(--font-dm-sans), sans-serif" }}
    >
      {/* Hero-style orange/violet radial glows (no grid) */}
      <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden" aria-hidden="true">
        <div className="absolute left-[-8%] top-[28%] h-[56%] w-[48%] rounded-full bg-[radial-gradient(closest-side,rgba(251,146,60,0.22),rgba(251,146,60,0)_74%)] blur-[90px]" />
        <div className="absolute right-[-8%] top-[8%] h-[58%] w-[46%] rounded-full bg-[radial-gradient(closest-side,rgba(168,85,247,0.20),rgba(168,85,247,0)_74%)] blur-[100px]" />
        <div className="absolute left-1/2 top-[-8%] h-[30%] w-[56%] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(251,146,60,0.12),rgba(251,146,60,0)_74%)] blur-[70px]" />
      </div>
      <div className="relative z-10 mx-auto max-w-[1200px] px-4 py-16 sm:px-6 lg:px-8">
        {/* Top: brand + utility rows grouped on a soft warm panel */}
        <div className="rounded-2xl border border-orange-200/80 bg-gradient-to-b from-[#FFFDFB] to-white/50 px-5 py-6 shadow-[0_1px_2px_rgba(2,6,23,0.04)] sm:px-8 sm:py-7">
          {/* Brand strip */}
          <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
            <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:gap-6">
              <a href="https://keploy.io" aria-label="Keploy home" className="shrink-0">
                <Image
                  src={logo}
                  alt="Keploy Logo"
                  unoptimized
                  className="h-11 w-[88px] object-contain"
                />
              </a>
              <p className="max-w-sm text-base leading-relaxed text-gray-600">
                {footerSettings.tagline}
              </p>
            </div>
            <div className="flex shrink-0 gap-3">
              <a
                href={footerSettings.getStartedUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="group inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-gradient-to-r from-orange-500 to-red-500 px-5 py-2.5 text-base font-semibold text-white transition-all hover:from-red-500 hover:to-orange-500"
              >
                Get started
                <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
              </a>
              <a
                href={footerSettings.bookDemoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center whitespace-nowrap rounded-full border border-gray-300 px-5 py-2.5 text-base font-semibold text-gray-700 transition-colors hover:border-gray-400 hover:bg-gray-50"
              >
                Book a demo
              </a>
            </div>
          </div>

          {/* Divider */}
          <div className="my-5 h-px bg-gray-200/70" />

          {/* Secondary strip: socials · AI summary · compliance */}
          <div className="flex flex-col gap-6 md:flex-row md:items-start md:justify-between md:gap-8">
            <UtilityGroup label="Follow us">
              <Socials />
            </UtilityGroup>
            <UtilityGroup label="Summarize with AI">
              <AiToolIcons />
            </UtilityGroup>
            <UtilityGroup label="Compliance & certifications">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
                <ComplianceBadges />
                <TrustCenterLink />
              </div>
            </UtilityGroup>
          </div>
        </div>

        {/* Columns — masonry-style multi-columns on small/tablet (no forced row
            gaps from uneven column lengths), explicit 9-up grid on xl. */}
        <div className="columns-2 gap-x-4 pb-10 pt-14 [&>*]:mb-10 [&>*]:break-inside-avoid sm:columns-3 sm:gap-x-6 md:columns-4 xl:grid xl:grid-cols-9 xl:gap-x-6 xl:gap-y-10 xl:[&>*]:mb-0">
          {megaColumnsDocs.map((column) => (
            <LinkColumn key={column.title} column={column} />
          ))}
        </div>

        {/* Bottom section: contact lines (left) and legal links (right) share the
            same five-row rhythm, with the copyright line below. */}
        <div className="border-t border-gray-200 pt-8">
          <div className="flex flex-col gap-8 lg:flex-row lg:justify-between">
            <div className="space-y-2.5">
              <p className="flex items-start gap-1.5 text-[13px] text-gray-600">
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gray-400" aria-hidden="true" />
                <span>
                  {footerSettings.headquarters.line1}, {footerSettings.headquarters.line2}
                </span>
              </p>
              {contactInquiries.map((inq) => (
                <p key={inq.email} className="text-[13px] text-gray-600">
                  {inq.label}:{" "}
                  <a
                    href={`mailto:${inq.email}`}
                    className="underline decoration-gray-300 underline-offset-2 transition-colors hover:text-orange-600 hover:decoration-orange-400"
                  >
                    {inq.email}
                  </a>
                </p>
              ))}
              <button
                type="button"
                data-testid="footer-do-not-sell-share"
                onClick={() => void handleDoNotSellOrShare()}
                className="block text-left text-[13px] tracking-[inherit] text-gray-600 transition-colors hover:text-gray-900"
              >
                Do Not Sell or Share My Personal Information
              </button>
              {dnssConfirmed && (
                <p
                  role="status"
                  aria-live="polite"
                  data-testid="footer-do-not-sell-share-status"
                  className="text-[13px] text-green-700"
                >
                  Your opt-out preference has been saved.
                </p>
              )}
            </div>
            <ul className="flex flex-wrap gap-x-5 gap-y-2.5 text-[13px] sm:grid sm:grid-flow-col sm:grid-rows-5 sm:justify-start sm:gap-x-12">
              {legalLinks.map((link) => (
                <Fragment key={link.title}>
                  <li>
                    <a href={toLandingUrl(link.href)} className="text-[13px] text-gray-600 transition-colors hover:text-gray-900">
                      {link.title}
                    </a>
                  </li>
                  {link.href === "/legal/cookie-policy" && (
                    <li>
                      <button
                        type="button"
                        data-testid="footer-cookie-settings"
                        onClick={() => window.dispatchEvent(new Event(OPEN_COOKIE_PREFERENCES_EVENT))}
                        className="text-[13px] tracking-[inherit] text-gray-600 transition-colors hover:text-gray-900"
                      >
                        Cookie settings
                      </button>
                    </li>
                  )}
                </Fragment>
              ))}
            </ul>
          </div>
          <p className="mt-8 text-[13px] text-gray-500">
            © {process.env.NEXT_PUBLIC_BUILD_YEAR} {footerSettings.companyName} Inc. All rights reserved.
          </p>
        </div>
      </div>
    </footer>
  );
}
