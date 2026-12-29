import { useEffect, useState } from "react";
import {
  isAdsAllowed,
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

export function useAdsAllowed(): boolean {
  const [allowed, setAllowed] = useState(false);

  useEffect(() => {
    const sync = () => setAllowed(isAdsAllowed());
    sync();
    return subscribeConsentChange(sync);
  }, []);

  return allowed;
}
