import { useEffect, useState } from "react";
import {
  isCategoryAllowed,
  subscribeConsentChange,
  type OptionalConsentCategory,
} from "../lib/cookie-consent";

export function useCategoryConsent(category: OptionalConsentCategory): boolean {
  const [allowed, setAllowed] = useState(false);

  useEffect(() => {
    const sync = () => setAllowed(isCategoryAllowed(category));
    sync();
    return subscribeConsentChange(sync);
  }, [category]);

  return allowed;
}

/**
 * Atomically evaluates analytics and marketing consent in a single effect and
 * exposes a `ready` flag so remounts on SPA navigation do not treat the
 * pre-sync `{ false, false }` hydration state as a mid-session revocation.
 */
export function useAnalyticsAndMarketingConsent(): {
  ready: boolean;
  analytics: boolean;
  marketing: boolean;
} {
  const [state, setState] = useState({
    ready: false,
    analytics: false,
    marketing: false,
  });

  useEffect(() => {
    const sync = () => {
      const analytics = isCategoryAllowed("analytics");
      const marketing = isCategoryAllowed("marketing");
      setState((prev) =>
        prev.ready && prev.analytics === analytics && prev.marketing === marketing
          ? prev
          : { ready: true, analytics, marketing }
      );
    };
    sync();
    return subscribeConsentChange(sync);
  }, []);

  return state;
}
