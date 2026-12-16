import { useEffect, useState } from "react";
import {
  applyConsentChoices,
  dismissCookieNotice,
  expireAnalyticsCookies,
  expireMarketingCookies,
  getClientConsentMode,
  getDefaultModalChoices,
  hasRevokedAnyCategory,
  isCategoryAllowed,
  isGlobalPrivacyControlEnabled,
  marketingOptOutSignal,
  mirrorLocalRefusalsToCookieOnce,
  OPEN_COOKIE_PREFERENCES_EVENT,
  parseConsentChoiceCookies,
  readStoredConsent,
  resolveCookieOptInRegions,
  shouldShowCookieBanner,
  type ConsentCategory,
  type ConsentMode,
  type CookieOptInRegions,
  type OptionalConsentCategory,
  type OptionalConsentChoices,
} from "../lib/cookie-consent";

interface CookieCategoryItem {
  id: ConsentCategory;
  title: string;
  description: string;
  tools: string[];
  isNecessary?: boolean;
}

function buildCookieCategories(optInRegions: CookieOptInRegions): readonly CookieCategoryItem[] {
  return [
    {
      id: "necessary",
      title: "Necessary",
      description:
        "Required for core website functionality, security, and storing your cookie consent preferences.",
      tools: [
        "Consent preference storage — remembers your selected cookie preferences across keploy.io",
        optInRegions === "EEA_UK_CH"
          ? "keploy_consent_mode (session cookie) — records whether opt-in or opt-out defaults apply to your visit"
          : "keploy_consent_mode (session cookie) — records the consent mode for your visit",
      ],
      isNecessary: true,
    },
    {
      id: "analytics",
      title: "Analytics",
      description: "Helps us understand how visitors use keploy.io and test website improvements.",
      tools: [
        "Google Analytics — website traffic and event measurement",
        "Microsoft Clarity — session heatmaps and interaction analytics",
        "Convert — A/B testing experiments on main pages (loads a few seconds after first interaction)",
        "Keploy Session Telemetry (telemetry.keploy.io) — first-party session analytics",
        "Keploy UI capture: masked session recording",
      ],
    },
    {
      id: "marketing",
      title: "Marketing",
      description:
        "Used for advertising measurement, retargeting, and identifying the company or person visiting our website.",
      tools: [
        "Meta Pixel — advertising measurement and retargeting",
        "LinkedIn Insight Tag — advertising measurement and LinkedIn retargeting",
        "Apollo — company and visitor identification",
        "RB2B — company and visitor identification",
        "Vector — company and visitor identification",
      ],
    },
    {
      id: "functional",
      title: "Functional",
      description:
        "Enables optional interactive features across keploy.io, including support chat, blog reader tools, interactive product demos, and embedded videos. Your choice applies across keploy.io; see the Cookie Policy for details.",
      tools: [
        "Chatwoot — support chat widget on keploy.io (loads on first click, key, or tap, or after 60 seconds)",
        "Google Reader Revenue Manager — reader engagement tools on blog pages",
        "Storylane — interactive product demo on keploy.io/plugins",
        "YouTube (privacy-enhanced) — embedded videos on keploy.io/thank-you and keploy.io/affiliates-program",
      ],
    },
  ];
}

export default function CookieBanner() {
  const [showBanner, setShowBanner] = useState(false);
  const [showPreferences, setShowPreferences] = useState(false);
  const [saving, setSaving] = useState(false);
  const [consentMode, setConsentMode] = useState<ConsentMode>("opt_in");
  const [browserPrivacySignal, setBrowserPrivacySignal] = useState<"gpc" | null>(null);
  const [choices, setChoices] = useState<OptionalConsentChoices>({
    analytics: false,
    marketing: false,
    functional: false,
  });
  const optInRegions = resolveCookieOptInRegions();
  const cookieCategories = buildCookieCategories(optInRegions);

  const syncPrivacySignal = (): "gpc" | null => {
    const signal: "gpc" | null = isGlobalPrivacyControlEnabled() ? "gpc" : null;
    setBrowserPrivacySignal(signal);
    return signal;
  };

  useEffect(() => {
    const mode = getClientConsentMode();
    setConsentMode(mode);
    syncPrivacySignal();

    // Actively expire marketing/ad cookies on mount under GPC or DNSS.
    if (marketingOptOutSignal() !== null) {
      expireMarketingCookies();
    }
    const stored = readStoredConsent();
    const cookieChoice = parseConsentChoiceCookies(
      typeof document !== "undefined" ? document.cookie : ""
    );
    if (cookieChoice.analytics === false || stored?.analytics === false) {
      expireAnalyticsCookies();
    }

    // Single-shot on-mount mirror for pre-existing localStorage refusals.
    void mirrorLocalRefusalsToCookieOnce();

    let timer: ReturnType<typeof setTimeout> | undefined;
    if (shouldShowCookieBanner({ mode })) {
      timer = setTimeout(() => {
        setShowBanner(true);
      }, 0);
    }

    const onOpenPreferences = () => {
      const currentMode = getClientConsentMode();
      setConsentMode(currentMode);
      syncPrivacySignal();
      setChoices(getDefaultModalChoices(currentMode, readStoredConsent()));
      setShowBanner(false);
      setShowPreferences(true);
    };
    window.addEventListener(OPEN_COOKIE_PREFERENCES_EVENT, onOpenPreferences);

    return () => {
      if (timer !== undefined) clearTimeout(timer);
      window.removeEventListener(OPEN_COOKIE_PREFERENCES_EVENT, onOpenPreferences);
    };
  }, []);

  useEffect(() => {
    if (!showPreferences) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowPreferences(false);
        if (shouldShowCookieBanner()) {
          setShowBanner(true);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showPreferences]);

  const commitChoices = async (next: OptionalConsentChoices) => {
    if (saving) return;
    setSaving(true);
    try {
      const previousAllowed: OptionalConsentChoices = {
        analytics: isCategoryAllowed("analytics"),
        marketing: isCategoryAllowed("marketing"),
        functional: isCategoryAllowed("functional"),
      };
      const saved = await applyConsentChoices(next);
      setShowBanner(false);
      setShowPreferences(false);
      if (
        hasRevokedAnyCategory(previousAllowed, {
          analytics: saved.analytics,
          marketing: saved.marketing,
          functional: saved.functional,
        }) &&
        typeof window !== "undefined"
      ) {
        window.location.reload();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleAcceptAll = () => {
    void commitChoices({
      analytics: true,
      marketing: browserPrivacySignal === null,
      functional: true,
    });
  };

  const handleRejectAll = () => {
    void commitChoices({ analytics: false, marketing: false, functional: false });
  };

  const handleOkDismiss = () => {
    dismissCookieNotice();
    setShowBanner(false);
  };

  const handleManage = () => {
    const currentMode = getClientConsentMode();
    setConsentMode(currentMode);
    syncPrivacySignal();
    setChoices(getDefaultModalChoices(currentMode, readStoredConsent()));
    setShowBanner(false);
    setShowPreferences(true);
  };

  const handleClose = () => {
    setShowPreferences(false);
    if (shouldShowCookieBanner()) {
      setShowBanner(true);
    }
  };

  const handleToggle = (category: OptionalConsentCategory) => {
    if (category === "marketing" && browserPrivacySignal !== null) {
      return;
    }
    setChoices((prev) => ({ ...prev, [category]: !prev[category] }));
  };

  if (!showBanner && !showPreferences) return null;

  return (
    <>
      {showBanner && (
        <div
          role="region"
          aria-label={consentMode === "opt_out" ? "Cookie notice" : "Cookie consent"}
          data-testid="cookie-banner"
          className="fixed bottom-0 left-0 right-0 z-[99] bg-white p-4 shadow-lg border-t border-gray-200"
        >
          <div className="mx-auto max-w-6xl flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="text-gray-900 text-base w-full font-medium">
              We value your privacy
              <p className="text-gray-700 text-sm mt-1 font-normal">
                {consentMode === "opt_in"
                  ? "We use optional cookies and similar tools for analytics, session recording, advertising (including showing you ads on other sites and identifying visiting companies or individuals), and reader tools only with your consent. You can accept all, reject optional cookies, or manage your preferences. "
                  : "We use cookies and similar tools for analytics, session recording, and advertising, including showing you ads on other sites and identifying visiting companies or individuals. You can opt out or manage your preferences at any time. "}
                <a
                  href="https://keploy.io/legal/cookie-policy"
                  className="text-orange-600 hover:text-orange-700 underline"
                >
                  Cookie Policy
                </a>
                {" · "}
                <a
                  href="https://keploy.io/legal/privacy-policy"
                  className="text-orange-600 hover:text-orange-700 underline"
                >
                  Privacy Policy
                </a>
              </p>
            </div>
            <div className="flex flex-col w-full sm:w-auto sm:flex-row gap-2 shrink-0">
              {consentMode === "opt_out" ? (
                <>
                  <button
                    type="button"
                    disabled={saving}
                    data-testid="cookie-banner-opt-out"
                    onClick={handleRejectAll}
                    className="px-4 py-2 text-sm font-medium rounded-md border border-gray-300 bg-white text-gray-900 hover:bg-gray-100"
                  >
                    Opt out
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    data-testid="cookie-banner-manage"
                    onClick={handleManage}
                    className="px-4 py-2 text-sm font-medium rounded-md border border-gray-300 bg-white text-gray-900 hover:bg-gray-100"
                  >
                    Manage
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    data-testid="cookie-banner-ok"
                    onClick={handleOkDismiss}
                    className="px-4 py-2 text-sm font-medium rounded-md bg-orange-600 text-white hover:bg-orange-700 shadow-sm"
                  >
                    OK
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={saving}
                    data-testid="cookie-banner-reject-all"
                    onClick={handleRejectAll}
                    className="px-4 py-2 text-sm font-medium rounded-md border border-gray-300 bg-white text-gray-900 hover:bg-gray-100"
                  >
                    Reject All
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    data-testid="cookie-banner-customize"
                    onClick={handleManage}
                    className="px-4 py-2 text-sm font-medium rounded-md border border-gray-300 bg-white text-gray-900 hover:bg-gray-100"
                  >
                    Customize
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    data-testid="cookie-banner-accept-all"
                    onClick={handleAcceptAll}
                    className="px-4 py-2 text-sm font-medium rounded-md bg-orange-600 text-white hover:bg-orange-700 shadow-sm"
                  >
                    Accept All
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {showPreferences && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cookie-prefs-title"
        >
          <div className="w-full max-w-xl max-h-[85vh] bg-white rounded-lg shadow-xl flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-200 flex items-center justify-between">
              <h2 id="cookie-prefs-title" className="text-lg font-semibold text-gray-900">
                Customize Consent Preferences
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={handleClose}
                className="text-gray-500 hover:text-gray-800 px-2 py-1 text-lg leading-none"
              >
                ×
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
              <p className="text-sm text-gray-600">
                {consentMode === "opt_in"
                  ? optInRegions === "EEA_UK_CH"
                    ? "In the European Economic Area, the United Kingdom, and Switzerland, or when we cannot tell where you are, optional Analytics, Marketing, and Functional tools are only loaded after you grant consent."
                    : "Optional Analytics, Marketing, and Functional tools are only loaded after you grant consent."
                  : "Optional Analytics, Marketing, and Functional tools are enabled by default and you can opt out or turn any category off here."}
                {" "}Your preferences apply across keploy.io; see the{" "}
                <a
                  href="https://keploy.io/legal/cookie-policy"
                  className="text-orange-600 hover:text-orange-700 underline"
                >
                  Cookie Policy
                </a>{" "}
                for details.
              </p>

              {cookieCategories.map((category) => {
                const isMarketingLocked =
                  category.id === "marketing" && browserPrivacySignal !== null;
                const isChecked = category.isNecessary
                  ? true
                  : isMarketingLocked
                    ? false
                    : choices[category.id as OptionalConsentCategory];
                return (
                  <div key={category.id} className="border border-gray-200 rounded-md p-4">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-medium text-gray-900 text-sm">{category.title}</span>
                      {category.isNecessary ? (
                        <span className="text-green-700 text-xs font-semibold">Always Active</span>
                      ) : (
                        <button
                          type="button"
                          role="switch"
                          disabled={isMarketingLocked}
                          aria-checked={isChecked}
                          aria-label={`Enable ${category.title} cookies`}
                          data-testid={`cookie-toggle-${category.id}`}
                          onClick={() => handleToggle(category.id as OptionalConsentCategory)}
                          className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors ${
                            isMarketingLocked ? "cursor-not-allowed opacity-60" : "cursor-pointer"
                          } ${isChecked ? "bg-orange-600" : "bg-gray-300"}`}
                        >
                          <span
                            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                              isChecked ? "translate-x-5" : "translate-x-0"
                            }`}
                          />
                        </button>
                      )}
                    </div>
                    <p className="mt-1.5 text-xs text-gray-600">{category.description}</p>
                    {isMarketingLocked && (
                      <p
                        data-testid="cookie-marketing-signal-notice"
                        className="mt-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5"
                      >
                        Your browser&apos;s Global Privacy Control (GPC) signal is active, so Marketing &amp; Advertising cookies are disabled.
                      </p>
                    )}
                    <ul className="mt-2 px-4 py-2 bg-gray-100 text-xs text-gray-700 rounded list-disc list-inside space-y-1">
                      {category.tools.map((tool) => (
                        <li key={tool}>{tool}</li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>

            <div className="px-6 py-4 border-t border-gray-200 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={handleRejectAll}
                className="px-4 py-2 text-sm font-medium rounded-md border border-gray-300 bg-white text-gray-900 hover:bg-gray-100"
              >
                Reject All
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void commitChoices(choices)}
                className="px-4 py-2 text-sm font-medium rounded-md border border-orange-600 bg-white text-orange-600 hover:bg-orange-50"
              >
                Save My Preferences
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleAcceptAll}
                className="px-4 py-2 text-sm font-medium rounded-md bg-orange-600 text-white hover:bg-orange-700 shadow-sm"
              >
                Accept All
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
