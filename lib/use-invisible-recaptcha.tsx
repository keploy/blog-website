import { useCallback, useEffect, useRef, useState } from 'react';
import Script from 'next/script';

declare global {
  interface Window {
    grecaptcha?: {
      enterprise?: {
        ready: (cb: () => void) => void;
        execute: (siteKey: string, opts: { action: string }) => Promise<string>;
      };
    };
  }
}

/** How long to wait for the reCAPTCHA script before failing open (ms). */
const CAPTCHA_WATCHDOG_MS = 10000;
/** How long getToken() waits for an in-flight script load before failing open (ms). */
const WAIT_FOR_SCRIPT_MS = 3500;
/** Poll cadence while waiting for window.grecaptcha.enterprise to attach (ms). */
const WAIT_POLL_MS = 50;
/** Ceiling on a single execute() call — a hung call must not strand the lead (ms). */
const EXECUTE_TIMEOUT_MS = 5000;

export const RECAPTCHA_SITE_KEY = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY;
export const RECAPTCHA_SCRIPT_URL =
  process.env.NEXT_PUBLIC_RECAPTCHA_SCRIPT_URL ||
  'https://www.google.com/recaptcha/enterprise.js';

// Shared script failure state across concurrent hook instances on the same
// page (next/script deduplicates by src, so onError only fires on one mount).
let sharedScriptFailed = false;
const sharedListeners = new Set<() => void>();

function notifySharedListeners() {
  sharedListeners.forEach((fn) => fn());
}

/**
 * Invisible score-based reCAPTCHA Enterprise, mirroring the landing repo's
 * ReportGate flow: tokens are minted at submit time via
 * grecaptcha.enterprise.execute() and verified server-side. If the script is
 * still loading at submit time, getToken() awaits it briefly; if the script is
 * blocked or fails to load, getToken() resolves to an empty string so callers
 * never hang (lead capture accepts fail-open, while /public/newsletter fails
 * closed on the server and surfaces a verification error to the visitor).
 *
 * The badge is hidden globally (styles/index.css), which Google's terms
 * permit only when the "Protected by reCAPTCHA" attribution is shown next
 * to the form — render `RecaptchaAttribution` there.
 *
 * Render the returned `script` element while the host form is mounted.
 */
export function useInvisibleRecaptcha(active: boolean) {
  const [activatedByCall, setActivatedByCall] = useState(false);
  const effectiveActive = active || activatedByCall;
  const effectiveActiveRef = useRef(effectiveActive);
  effectiveActiveRef.current = effectiveActive;
  const [scriptReady, setScriptReady] = useState(false);
  const [captchaFailed, setCaptchaFailed] = useState(false);
  const captchaFailedRef = useRef(false);
  const unmountedRef = useRef(false);
  const waitersRef = useRef<Array<() => void>>([]);
  const cleanupsRef = useRef<Set<() => void>>(new Set());

  const wakeWaiters = useCallback(() => {
    const pending = waitersRef.current;
    waitersRef.current = [];
    for (const notify of pending) notify();
  }, []);

  const markReady = useCallback(() => {
    sharedScriptFailed = false;
    if (!unmountedRef.current) setScriptReady(true);
    wakeWaiters();
    notifySharedListeners();
  }, [wakeWaiters]);

  const markFailed = useCallback(() => {
    sharedScriptFailed = true;
    captchaFailedRef.current = true;
    if (!unmountedRef.current) setCaptchaFailed(true);
    wakeWaiters();
    notifySharedListeners();
  }, [wakeWaiters]);

  // Clear every pending waitForEnterprise / execute timer on unmount so SPA
  // navigation never leaves dangling intervals or timeouts behind.
  useEffect(() => {
    unmountedRef.current = false;
    const cleanups = cleanupsRef.current;
    return () => {
      unmountedRef.current = true;
      cleanups.forEach((cancel) => cancel());
      cleanups.clear();
      waitersRef.current = [];
    };
  }, []);

  // On re-navigation the script may already be in the window before this
  // hook's Script element mounts (next/script re-fires onReady on remount,
  // but only after mount) — recover the ready state immediately.
  useEffect(() => {
    if (effectiveActive && !scriptReady && window.grecaptcha?.enterprise) markReady();
  }, [effectiveActive, scriptReady, markReady]);

  // Fail-open watchdog: Script onError only fires for outright load failures.
  // A stalled request or blocked follow-up resources would otherwise never
  // resolve. If the script actually arrived but onReady was swallowed,
  // recover instead of failing.
  useEffect(() => {
    if (!effectiveActive || !RECAPTCHA_SITE_KEY || scriptReady || captchaFailed) return;
    const timer = setTimeout(() => {
      if (window.grecaptcha?.enterprise) markReady();
      else markFailed();
    }, CAPTCHA_WATCHDOG_MS);
    return () => clearTimeout(timer);
  }, [effectiveActive, scriptReady, captchaFailed, markReady, markFailed]);

  const waitForEnterprise = (
    forceActive = false,
  ): Promise<
    NonNullable<NonNullable<Window['grecaptcha']>['enterprise']> | undefined
  > => {
    if (typeof window === 'undefined' || !RECAPTCHA_SITE_KEY || unmountedRef.current) {
      return Promise.resolve(undefined);
    }
    if (window.grecaptcha?.enterprise) {
      sharedScriptFailed = false;
      return Promise.resolve(window.grecaptcha.enterprise);
    }
    if ((!effectiveActiveRef.current && !forceActive) || captchaFailedRef.current || sharedScriptFailed) {
      return Promise.resolve(undefined);
    }
    return new Promise((resolve) => {
      let settled = false;
      const finish = (cancelled: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        clearInterval(poller);
        waitersRef.current = waitersRef.current.filter((fn) => fn !== onEvent);
        sharedListeners.delete(onEvent);
        cleanupsRef.current.delete(cancel);
        resolve(cancelled ? undefined : window.grecaptcha?.enterprise);
      };
      const cancel = () => finish(true);
      const onEvent = () => {
        if (unmountedRef.current) {
          finish(true);
          return;
        }
        if (window.grecaptcha?.enterprise || captchaFailedRef.current || sharedScriptFailed) {
          finish(false);
        }
      };
      const timeout = setTimeout(() => finish(false), WAIT_FOR_SCRIPT_MS);
      const poller = setInterval(onEvent, WAIT_POLL_MS);
      waitersRef.current.push(onEvent);
      sharedListeners.add(onEvent);
      cleanupsRef.current.add(cancel);
    });
  };

  // Mint a token invisibly; resolve '' on any failure or hang (fail open).
  // If submit arrives before focus/pointerdown activated the loader, trigger
  // loading now and await enterprise.js briefly so autofilled submits succeed.
  const getToken = async (action: string): Promise<string> => {
    if (!RECAPTCHA_SITE_KEY || unmountedRef.current) return '';
    if (!effectiveActiveRef.current) {
      effectiveActiveRef.current = true;
      setActivatedByCall(true);
    }
    const enterprise = await waitForEnterprise(true);
    if (!enterprise || unmountedRef.current) return '';
    return new Promise<string>((resolve) => {
      let settled = false;
      const settle = (token: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        cleanupsRef.current.delete(cancel);
        resolve(token);
      };
      const cancel = () => settle('');
      const timer = setTimeout(() => settle(''), EXECUTE_TIMEOUT_MS);
      cleanupsRef.current.add(cancel);
      try {
        enterprise.ready(() => {
          if (settled || unmountedRef.current) {
            settle('');
            return;
          }
          enterprise
            .execute(RECAPTCHA_SITE_KEY, { action })
            .then(settle)
            .catch(() => settle(''));
        });
      } catch {
        settle('');
      }
    });
  };

  const script =
    effectiveActive && RECAPTCHA_SITE_KEY ? (
      <Script
        src={`${RECAPTCHA_SCRIPT_URL}?render=${RECAPTCHA_SITE_KEY}`}
        strategy="afterInteractive"
        onReady={markReady}
        onError={markFailed}
      />
    ) : null;

  return { script, getToken, scriptReady, captchaFailed };
}

/** Required whenever the badge is hidden (Google's terms). */
export function RecaptchaAttribution() {
  if (!RECAPTCHA_SITE_KEY) return null;
  return (
    <span className="text-xs text-gray-400 block text-center">
      Protected by reCAPTCHA &mdash;{' '}
      <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer" className="underline">
        Privacy
      </a>
      {' & '}
      <a href="https://policies.google.com/terms" target="_blank" rel="noopener noreferrer" className="underline">
        Terms
      </a>
    </span>
  );
}
