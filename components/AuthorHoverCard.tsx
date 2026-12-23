import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/router";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { resolveAuthorAvatar } from "../lib/constants";
import { sanitizeAuthorSlug } from "../utils/sanitizeAuthorSlug";

type AuthorProfile = {
  name: string;
  avatarUrl: string;
  bio: string;
};

type PopupPosition = { top: number; left: number; width: number };

const POPUP_WIDTH = 288;
const VIEWPORT_GAP = 8;
const CLOSE_DELAY_MS = 120;

/**
 * One request per author per page load, shared by every card. A failed lookup
 * is evicted so the next hover retries instead of pinning the failure.
 */
const profileRequests = new Map<string, Promise<AuthorProfile | null>>();

function loadAuthorProfile(basePath: string, name: string) {
  const key = name.toLowerCase();
  const cached = profileRequests.get(key);
  if (cached) return cached;

  const request = fetch(
    `${basePath}/api/author-profile?name=${encodeURIComponent(name)}`
  )
    .then((res) => (res.ok ? (res.json() as Promise<AuthorProfile>) : null))
    .catch(() => null)
    .then((profile) => {
      if (!profile) profileRequests.delete(key);
      return profile;
    });

  profileRequests.set(key, request);
  return request;
}

const ArrowRightIcon = () => (
  <svg
    width="12"
    height="12"
    viewBox="0 0 16 16"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    <path
      d="M3 8h10M9 4l4 4-4 4"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/**
 * Author name on a blog card with a hover/focus/tap popup showing the
 * author's avatar, name and short bio. The popup is portaled to <body> so the
 * card's `overflow-hidden` (image zoom) can never clip it, and it is positioned
 * from the trigger's viewport rect, clamped to stay on screen at any width.
 */
export default function AuthorHoverCard({ name }: { name: string }) {
  const router = useRouter();
  const displayName = (name || "").trim() || "Anonymous";
  const popupId = useId();

  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  // A tapped popup stays until an outside click or Escape; hover popups close
  // as soon as the pointer leaves.
  const [pinned, setPinned] = useState(false);
  const [position, setPosition] = useState<PopupPosition | null>(null);
  const [profile, setProfile] = useState<AuthorProfile | null>(null);
  const [loading, setLoading] = useState(false);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Which side of the trigger the popup opens on, chosen after measuring it.
  const placementRef = useRef<"below" | "above">("below");
  // Set when focus is returned to the trigger on purpose (leaving the popup),
  // so the trigger's onFocus does not immediately reopen it.
  const suppressOpen = useRef(false);

  useEffect(() => {
    setMounted(true);
    return () => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
    };
  }, []);

  const cancelClose = useCallback(() => {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }, []);

  const scheduleClose = useCallback(() => {
    cancelClose();
    closeTimer.current = setTimeout(() => {
      if (!pinned) setOpen(false);
    }, CLOSE_DELAY_MS);
  }, [cancelClose, pinned]);

  const openPopup = useCallback(() => {
    cancelClose();
    setOpen(true);
  }, [cancelClose]);

  const updatePosition = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.min(POPUP_WIDTH, window.innerWidth - VIEWPORT_GAP * 2);
    const left = Math.min(
      Math.max(VIEWPORT_GAP, rect.left),
      window.innerWidth - width - VIEWPORT_GAP
    );
    const height = panelRef.current?.offsetHeight || 0;
    const top =
      placementRef.current === "above"
        ? Math.max(VIEWPORT_GAP, rect.top - height - 6)
        : rect.bottom + 6;
    setPosition({ top, left, width });
  }, []);

  // Measure the rendered popup and flip it above the trigger when there is no
  // room below (e.g. hovering an author near the bottom of the viewport).
  useLayoutEffect(() => {
    if (!open) {
      placementRef.current = "below";
      return;
    }
    const rect = triggerRef.current?.getBoundingClientRect();
    const height = panelRef.current?.offsetHeight || 0;
    if (!rect || !height) return;

    const fitsBelow =
      rect.bottom + 6 + height <= window.innerHeight - VIEWPORT_GAP;
    const fitsAbove = rect.top - 6 - height >= VIEWPORT_GAP;
    const next = !fitsBelow && fitsAbove ? "above" : "below";
    if (next !== placementRef.current) {
      placementRef.current = next;
      updatePosition();
    }
  });

  // Keep the fixed popup glued to the trigger while the page scrolls/resizes.
  useEffect(() => {
    if (!open) return;
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, updatePosition]);

  // Lazy-load the profile on first open; cards of the same author share the
  // request (and the HTTP cache).
  useEffect(() => {
    if (!open || profile) return;
    let active = true;
    setLoading(true);
    loadAuthorProfile(router.basePath || "", displayName).then((result) => {
      if (!active) return;
      setProfile(result);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [open, profile, displayName, router.basePath]);

  // Tap/click opened the popup: close it on any outside pointerdown.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        panelRef.current?.contains(target)
      ) {
        return;
      }
      setPinned(false);
      setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  const closeAndRefocus = useCallback(() => {
    setPinned(false);
    setOpen(false);
    if (document.activeElement !== triggerRef.current) {
      // Returning focus must not immediately reopen the popup via onFocus.
      suppressOpen.current = true;
      triggerRef.current?.focus();
    }
  }, []);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Escape" && open) {
      event.stopPropagation();
      closeAndRefocus();
      return;
    }
    if (event.key === "Tab" && open) {
      const inPanel = panelRef.current?.contains(event.target as Node);
      if (!inPanel) {
        // Tab from the trigger enters the popup instead of skipping over the
        // portaled content at the end of <body>.
        const focusable = panelRef.current?.querySelector<HTMLElement>(
          "a[href], button:not([disabled])"
        );
        if (focusable) {
          event.preventDefault();
          focusable.focus();
        }
      } else {
        // Tab from inside the popup returns to the trigger and closes it, so
        // the popover never traps keyboard focus.
        event.preventDefault();
        suppressOpen.current = true;
        setPinned(false);
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
  };

  const onTriggerFocus = () => {
    if (suppressOpen.current) {
      suppressOpen.current = false;
      return;
    }
    openPopup();
  };

  const onTriggerBlur = (event: React.FocusEvent) => {
    const next = event.relatedTarget as Node | null;
    if (next && panelRef.current?.contains(next)) return;
    scheduleClose();
  };

  const onPanelBlur = (event: React.FocusEvent) => {
    const next = event.relatedTarget as Node | null;
    if (next && triggerRef.current?.contains(next)) return;
    scheduleClose();
  };

  const toggle = () => {
    if (open && pinned) {
      setPinned(false);
      setOpen(false);
    } else {
      setPinned(true);
      setOpen(true);
    }
  };

  const profileName = profile?.name || displayName;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls={open ? popupId : undefined}
        data-testid="author-hover-trigger"
        className="cursor-pointer rounded-sm text-left underline decoration-dotted decoration-gray-400 underline-offset-4 transition-colors hover:text-orange-600 hover:decoration-orange-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 focus-visible:ring-offset-2"
        onMouseEnter={openPopup}
        onMouseLeave={scheduleClose}
        onFocus={onTriggerFocus}
        onBlur={onTriggerBlur}
        onClick={toggle}
        onKeyDown={onKeyDown}
      >
        {displayName}
      </button>

      {mounted &&
        open &&
        position &&
        createPortal(
          <div
            ref={panelRef}
            id={popupId}
            role="dialog"
            aria-label={`Author bio for ${displayName}`}
            data-testid="author-bio-popup"
            className="fixed z-[9999] rounded-lg border border-gray-200 bg-white p-3 shadow-xl"
            style={{
              top: position.top,
              left: position.left,
              width: position.width,
            }}
            onMouseEnter={cancelClose}
            onMouseLeave={scheduleClose}
            onBlur={onPanelBlur}
            onKeyDown={onKeyDown}
          >
            <div className="mb-2 flex items-center gap-2">
              <Image
                src={resolveAuthorAvatar(profile?.avatarUrl)}
                alt=""
                width={36}
                height={36}
                className="rounded-full border border-gray-200 object-cover"
                style={{ width: 36, height: 36, minWidth: 36 }}
              />
              <p
                className="truncate font-bold text-gray-900"
                style={{
                  fontFamily: "var(--font-dm-sans), sans-serif",
                  fontSize: "0.8125rem",
                }}
              >
                {profileName}
              </p>
            </div>

            {loading && !profile ? (
              <div className="space-y-1.5" aria-hidden="true">
                <div className="h-2.5 w-full animate-pulse rounded bg-gray-200" />
                <div className="h-2.5 w-11/12 animate-pulse rounded bg-gray-200" />
                <div className="h-2.5 w-2/3 animate-pulse rounded bg-gray-200" />
              </div>
            ) : (
              <p
                className="line-clamp-3 text-[11px] leading-relaxed text-gray-500"
                style={{ fontFamily: "var(--font-dm-sans), sans-serif" }}
              >
                {profile?.bio || "Keploy blog author."}
              </p>
            )}

            <div className="mb-2 mt-2 border-t border-gray-200" />

            <Link
              href={`/authors/${sanitizeAuthorSlug(profileName)}`}
              className="inline-flex items-center gap-1 text-xs font-semibold text-orange-500 transition-colors hover:text-orange-600"
              style={{ fontFamily: "var(--font-dm-sans), sans-serif" }}
            >
              View Profile <ArrowRightIcon />
            </Link>
          </div>,
          document.body
        )}
    </>
  );
}
