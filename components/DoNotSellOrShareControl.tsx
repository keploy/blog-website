import { useEffect, useRef, useState } from "react";
import {
  isDoNotSellOrShareEnabled,
  isGlobalPrivacyControlEnabled,
  optOutOfSaleOrSharing,
  subscribeConsentChange,
} from "../lib/cookie-consent";

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Persistent CPRA footer control ("Do Not Sell or Share My Personal Information")
 * that sets the shared `.keploy.io` opt-out cookie (`keploy_do_not_sell_share=1`)
 * without fabricating unrelated analytics or functional consent records.
 */
export default function DoNotSellOrShareControl() {
  const [open, setOpen] = useState(false);
  const [optedOut, setOptedOut] = useState(false);
  const [gpcActive, setGpcActive] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const sync = () => {
      setOptedOut(isDoNotSellOrShareEnabled());
      setGpcActive(isGlobalPrivacyControlEnabled());
    };
    sync();
    return subscribeConsentChange(sync);
  }, []);

  const closeDialog = () => {
    setOpen(false);
    // Return focus to the footer trigger after the dialog unmounts.
    if (typeof window !== "undefined") {
      window.requestAnimationFrame(() => {
        triggerRef.current?.focus();
      });
    }
  };

  useEffect(() => {
    if (!open) return;

    if (closeButtonRef.current) {
      closeButtonRef.current.focus();
    } else if (dialogRef.current) {
      dialogRef.current.focus();
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeDialog();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;

      const focusables = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
      );
      if (focusables.length === 0) {
        event.preventDefault();
        dialogRef.current.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;

      if (event.shiftKey) {
        if (!active || active === first || !dialogRef.current.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (!active || active === last || !dialogRef.current.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  const handleConfirmOptOut = () => {
    const { hadMarketingActive } = optOutOfSaleOrSharing();

    setOptedOut(true);
    setJustSaved(true);

    if (hadMarketingActive && typeof window !== "undefined") {
      window.location.reload();
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid="do-not-sell-share-link"
        onClick={() => {
          setJustSaved(false);
          setOpen(true);
        }}
        className="text-sm text-gray-500 hover:text-gray-900 underline underline-offset-2 transition-colors text-left"
      >
        Do Not Sell or Share My Personal Information
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center bg-black/50 p-4"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              closeDialog();
            }
          }}
        >
          <div
            ref={dialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="dnss-modal-title"
            data-testid="do-not-sell-share-modal"
            className="w-full max-w-md rounded-xl bg-white p-6 shadow-2xl border border-gray-200 text-left focus:outline-none"
          >
            <h2 id="dnss-modal-title" className="text-lg font-semibold text-gray-900">
              Do Not Sell or Share My Personal Information
            </h2>
            <p className="mt-2 text-sm text-gray-600 leading-relaxed">
              You can opt out of the sale or sharing of personal information for
              cross-context behavioral advertising on the Keploy blog. Confirming
              sets a first-party opt-out cookie and disables advertising and
              marketing tags (LinkedIn Insight Tag and Apollo) and Google
              Analytics advertising features on the blog, and shares the opt-out
              cookie with other Keploy web properties that support it.
            </p>

            {gpcActive && (
              <p
                data-testid="dnss-gpc-notice"
                className="mt-3 rounded-md bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900"
              >
                Your browser&apos;s Global Privacy Control (GPC) signal is active,
                so advertising and marketing sharing is already off.
              </p>
            )}

            {(optedOut || justSaved) && (
              <p
                data-testid="dnss-status-confirmed"
                className="mt-3 rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-900"
              >
                Your opt-out preference is active on the Keploy blog (and shared
                via cookie with other Keploy web properties that support it).
              </p>
            )}

            <p className="mt-3 text-xs text-gray-500">
              Learn more in our{" "}
              <a
                href="https://keploy.io/legal/CCPA"
                target="_blank"
                rel="noopener noreferrer"
                className="underline text-gray-700 hover:text-gray-900"
              >
                California Privacy Notice (CCPA/CPRA)
              </a>
              .
            </p>

            <div className="mt-5 flex items-center justify-end gap-3">
              <button
                ref={closeButtonRef}
                type="button"
                data-testid="do-not-sell-share-close"
                onClick={closeDialog}
                className="rounded-md border border-gray-300 px-3.5 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
              >
                Close
              </button>
              <button
                type="button"
                data-testid="do-not-sell-share-confirm"
                onClick={handleConfirmOptOut}
                className="rounded-md bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-800"
              >
                Confirm Opt-Out
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
