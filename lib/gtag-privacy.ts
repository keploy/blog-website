import {
  isDoNotSellOrShareEnabled,
  isGlobalPrivacyControlEnabled,
} from "./cookie-consent";

export const GA_TRACKING_ID = "G-GYS09X6KHS";

export interface GtagConsentPayload {
  ad_storage: "granted" | "denied";
  ad_user_data: "granted" | "denied";
  ad_personalization: "granted" | "denied";
  analytics_storage: "granted" | "denied";
}

export interface GtagConfigParams {
  restricted_data_processing: true;
  allow_google_signals: boolean;
  allow_ad_personalization_signals: false;
}

export interface GtagPrivacyWindow {
  dataLayer?: unknown[];
  gtag?: (...args: unknown[]) => void;
  __keployGtagPrivacyInit?: boolean;
  __keployGtagAdsAllowed?: boolean;
  __keployGtagAnalyticsAllowed?: boolean;
}

export function buildGtagConsentPayload(
  adsAllowed: boolean,
  analyticsAllowed: boolean = true
): GtagConsentPayload {
  const adsState = adsAllowed ? "granted" : "denied";
  const analyticsState = analyticsAllowed ? "granted" : "denied";
  return {
    ad_storage: adsState,
    ad_user_data: adsState,
    ad_personalization: adsState,
    analytics_storage: analyticsState,
  };
}

export function buildGtagConfigParams(adsAllowed: boolean): GtagConfigParams {
  return {
    restricted_data_processing: true,
    allow_google_signals: Boolean(adsAllowed),
    allow_ad_personalization_signals: false,
  };
}

export function ensureGtag(win?: GtagPrivacyWindow | null): (...args: unknown[]) => void {
  const target =
    win !== undefined
      ? win
      : typeof window !== "undefined"
        ? (window as unknown as GtagPrivacyWindow)
        : null;
  if (!target) {
    return () => {};
  }
  target.dataLayer = target.dataLayer || [];
  if (typeof target.gtag !== "function") {
    target.gtag = function () {
      target.dataLayer!.push(arguments);
    };
  }
  return target.gtag;
}

/**
 * Applies Google Consent Mode v2 and universal Restricted Data Processing
 * settings to `window.dataLayer`.
 *
 * On first invocation (when analytics is allowed), emits `consent default` +
 * `set restricted_data_processing true` before `gtag('config', ...)`. On
 * subsequent marketing or analytics consent changes (including cross-tab
 * revocation), emits `set` + `consent update` without re-calling `config`
 * (avoiding duplicate `page_view` hits).
 */
export function syncGtagPrivacyConfig(
  marketingAllowed: boolean,
  options?: {
    analyticsAllowed?: boolean;
    win?: GtagPrivacyWindow | null;
    nav?: { globalPrivacyControl?: unknown } | null;
    cookieHeader?: string | null;
  }
): boolean {
  const target =
    options && "win" in options
      ? options.win
      : typeof window !== "undefined"
        ? (window as unknown as GtagPrivacyWindow)
        : null;
  if (!target) return false;

  const gpc =
    options && "nav" in options
      ? isGlobalPrivacyControlEnabled(options.nav)
      : isGlobalPrivacyControlEnabled();
  const dnss =
    options && "cookieHeader" in options
      ? isDoNotSellOrShareEnabled(options.cookieHeader)
      : isDoNotSellOrShareEnabled();
  const analyticsAllowed =
    options && "analyticsAllowed" in options ? Boolean(options.analyticsAllowed) : true;
  const adsAllowed = Boolean(marketingAllowed) && !gpc && !dnss;
  const consentPayload = buildGtagConsentPayload(adsAllowed, analyticsAllowed);

  if (!target.__keployGtagPrivacyInit) {
    if (!analyticsAllowed) {
      return false;
    }
    const gtag = ensureGtag(target);
    target.__keployGtagPrivacyInit = true;
    target.__keployGtagAdsAllowed = adsAllowed;
    target.__keployGtagAnalyticsAllowed = analyticsAllowed;
    gtag("consent", "default", consentPayload);
    gtag("set", "restricted_data_processing", true);
  } else if (
    target.__keployGtagAdsAllowed !== adsAllowed ||
    target.__keployGtagAnalyticsAllowed !== analyticsAllowed
  ) {
    const gtag = ensureGtag(target);
    target.__keployGtagAdsAllowed = adsAllowed;
    target.__keployGtagAnalyticsAllowed = analyticsAllowed;
    gtag("set", "restricted_data_processing", true);
    gtag("set", buildGtagConfigParams(adsAllowed));
    gtag("consent", "update", consentPayload);
  }

  return adsAllowed;
}

/**
 * Builds the inline GA4 bootstrap snippet with fail-closed GPC and
 * `keploy_do_not_sell_share=1` evaluation, Consent Mode v2 default state before
 * config, universal Restricted Data Processing, and disabled ad personalization
 * signals.
 */
export function buildGtagBootstrapScript(gaId: string, adsAllowed: boolean): string {
  return `
          window.dataLayer = window.dataLayer || [];
          if (typeof window.gtag !== 'function') {
            window.gtag = function(){window.dataLayer.push(arguments);};
          }
          var gtag = window.gtag;
          var _gpc = false;
          try {
            _gpc = typeof navigator !== 'undefined' && navigator.globalPrivacyControl === true;
          } catch (e) {
            _gpc = true;
          }
          var _dnss = false;
          try {
            _dnss = typeof document !== 'undefined' && /(?:^|;\\s*)keploy_do_not_sell_share=\\s*1\\s*(?:;|$)/.test(document.cookie || '');
          } catch (e) {
            _dnss = true;
          }
          var _adsAllowed = !_gpc && !_dnss && ${JSON.stringify(Boolean(adsAllowed))};
          var _ads = _adsAllowed ? 'granted' : 'denied';
          if (!window.__keployGtagPrivacyInit) {
            window.__keployGtagPrivacyInit = true;
            window.__keployGtagAdsAllowed = _adsAllowed;
            window.__keployGtagAnalyticsAllowed = true;
            gtag('consent', 'default', {
              ad_storage: _ads,
              ad_user_data: _ads,
              ad_personalization: _ads,
              analytics_storage: 'granted'
            });
          }
          gtag('set', 'restricted_data_processing', true);
          gtag('js', new Date());
          gtag('config', ${JSON.stringify(gaId)}, {
            restricted_data_processing: true,
            allow_google_signals: _adsAllowed,
            allow_ad_personalization_signals: false
          });
        `;
}
