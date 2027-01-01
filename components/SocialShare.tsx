import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { FaFacebook, FaLinkedin } from "react-icons/fa";
import { FaXTwitter } from "react-icons/fa6";
import { buildShareLinks } from "../lib/share-links";

const COPY_FEEDBACK_MS = 2000;

/**
 * Share targets + copy-to-clipboard state for the current page.
 *
 * The URL is built from basePath + pathname only (no query string or
 * #fragment): utm parameters and TOC anchors would otherwise leak into every
 * shared link. Reused by the sidebar share block and the mobile sticky bar.
 */
export function useShareLinks() {
  const router = useRouter();
  const { pageUrl, x, facebook, linkedin } = buildShareLinks(
    router.asPath,
    router.basePath
  );

  const [copied, setCopied] = useState(false);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (resetTimer.current) clearTimeout(resetTimer.current);
    },
    []
  );

  const copyLink = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(pageUrl);
      setCopied(true);
      if (resetTimer.current) clearTimeout(resetTimer.current);
      resetTimer.current = setTimeout(() => setCopied(false), COPY_FEEDBACK_MS);
    } catch (err) {
      console.error("Copy failed", err);
    }
  }, [pageUrl]);

  return {
    pageUrl,
    twitterShare: x,
    facebookShare: facebook,
    linkedinShare: linkedin,
    copied,
    copyLink,
  };
}

const LinkIcon = ({ size = 16 }: { size?: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
  </svg>
);

const CheckIcon = ({ size = 16 }: { size?: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M20 6 9 17l-5-5" />
  </svg>
);

/**
 * Accessible share buttons (X, Facebook, LinkedIn, copy link).
 *
 * `orientation` lets the same buttons stack vertically in narrow rails and sit
 * in a row in the sidebar / sticky bar; `size` keeps the sticky bar compact.
 */
export default function ShareButtons({
  orientation = "horizontal",
  size = "md",
  className = "",
}: {
  orientation?: "horizontal" | "vertical";
  size?: "sm" | "md";
  className?: string;
}) {
  const { twitterShare, facebookShare, linkedinShare, copied, copyLink } =
    useShareLinks();

  const buttonSize = size === "sm" ? "w-8 h-8 text-sm" : "w-9 h-9 text-lg";
  const iconSize = size === "sm" ? 14 : 16;
  const iconCls = `${buttonSize} flex items-center justify-center rounded-full transition-transform duration-150 hover:scale-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-500 cursor-pointer`;

  return (
    <div
      data-testid="share-buttons"
      role="group"
      aria-label="Share this article"
      className={`flex items-center gap-2 ${
        orientation === "vertical" ? "flex-col" : "flex-row"
      } ${className}`}
    >
      <Link
        href={twitterShare}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Share on X (opens in a new tab)"
        data-testid="share-x"
        className={iconCls}
        style={{ backgroundColor: "#000", color: "#fff" }}
      >
        <FaXTwitter aria-hidden="true" />
      </Link>

      <Link
        href={facebookShare}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Share on Facebook (opens in a new tab)"
        data-testid="share-facebook"
        className={iconCls}
        style={{ backgroundColor: "#1877F2", color: "#fff" }}
      >
        <FaFacebook aria-hidden="true" />
      </Link>

      <Link
        href={linkedinShare}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Share on LinkedIn (opens in a new tab)"
        data-testid="share-linkedin"
        className={iconCls}
        style={{ backgroundColor: "#0A66C2", color: "#fff" }}
      >
        <FaLinkedin aria-hidden="true" />
      </Link>

      <button
        type="button"
        onClick={copyLink}
        aria-label={copied ? "Link copied to clipboard" : "Copy link to this article"}
        data-testid="share-copy"
        className={`${iconCls} border border-gray-300`}
        style={{ backgroundColor: "#fff", color: copied ? "#f97316" : "#6b7280" }}
      >
        {copied ? <CheckIcon size={iconSize} /> : <LinkIcon size={iconSize} />}
      </button>

      {/* Always rendered so screen readers announce the change; visually hidden
          until a copy succeeds. */}
      <span
        role="status"
        aria-live="polite"
        className={
          copied
            ? "text-orange-500 text-xs font-medium whitespace-nowrap"
            : "sr-only"
        }
      >
        {copied ? "Copied!" : ""}
      </span>
    </div>
  );
}
