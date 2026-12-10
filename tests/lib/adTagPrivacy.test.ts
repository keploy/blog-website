import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

import {
  CONSENT_MODE_COOKIE,
  CONSENT_SCHEMA_VERSION,
  CONSENT_STORAGE_KEY,
  CONSENT_TTL_MS,
  DO_NOT_SELL_SHARE_COOKIE,
  OPT_IN_COUNTRIES,
  REGION_UNKNOWN,
  UPSTREAM_CONSENT_MODE_HEADER,
  buildDoNotSellOrShareClearCookieStrings,
  buildDoNotSellOrShareCookieString,
  getDefaultModalChoices,
  isCategoryAllowed,
  isDoNotSellOrShareEnabled,
  isGlobalPrivacyControlEnabled,
  isKeployDomainHost,
  isOptInConsentCountry,
  normalizeGeoCountry,
  optOutOfSaleOrSharing,
  parseConsentModeCookie,
  parseDoNotSellOrShareCookie,
  parseStoredConsent,
  readTrustedPlatformGeoCountry,
  resolveConsentMode,
  resolveConsentModeFromHeaders,
  setDoNotSellOrShareOptOut,
  shouldClearDoNotSellOrShareOnOptIn,
  shouldShowCookieBanner,
  type CookieConsentPreferences,
} from "../../lib/cookie-consent";
import {
  GA_TRACKING_ID,
  buildGtagBootstrapScript,
  buildGtagConfigParams,
  buildGtagConsentPayload,
  syncGtagPrivacyConfig,
  type GtagPrivacyWindow,
} from "../../lib/gtag-privacy";
import { sendBlogLead } from "../../lib/blog-mql";
import { isNextDataRequest } from "../../middleware";

function makeHeaders(entries: Record<string, string>): Pick<Headers, "get"> & { has(name: string): boolean } {
  const map = new Map<string, string>();
  for (const [k, v] of Object.entries(entries)) {
    map.set(k.toLowerCase(), v);
  }
  return {
    get(name: string) {
      const val = map.get(name.toLowerCase());
      return val === undefined ? null : val;
    },
    has(name: string) {
      return map.has(name.toLowerCase());
    },
  };
}

function makeStored(overrides: Partial<CookieConsentPreferences> = {}): CookieConsentPreferences {
  return {
    version: CONSENT_SCHEMA_VERSION,
    necessary: true,
    analytics: true,
    marketing: true,
    functional: true,
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

function makeMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
    dump() {
      return Object.fromEntries(map.entries());
    },
  };
}

test("isGlobalPrivacyControlEnabled: strict === true only", () => {
  assert.equal(isGlobalPrivacyControlEnabled({ globalPrivacyControl: true }), true);
  assert.equal(isGlobalPrivacyControlEnabled({ globalPrivacyControl: false }), false);
  assert.equal(isGlobalPrivacyControlEnabled({ globalPrivacyControl: undefined }), false);
  assert.equal(isGlobalPrivacyControlEnabled({ globalPrivacyControl: null }), false);
  assert.equal(isGlobalPrivacyControlEnabled({ globalPrivacyControl: "1" }), false);
  assert.equal(isGlobalPrivacyControlEnabled({ globalPrivacyControl: 1 }), false);
  assert.equal(isGlobalPrivacyControlEnabled({ globalPrivacyControl: "true" }), false);
  assert.equal(isGlobalPrivacyControlEnabled({ globalPrivacyControl: {} }), false);
  assert.equal(isGlobalPrivacyControlEnabled({}), false);
  assert.equal(isGlobalPrivacyControlEnabled(null), false);
});

test("isGlobalPrivacyControlEnabled: fails closed (true) when getter throws", () => {
  const hostileNav = {};
  Object.defineProperty(hostileNav, "globalPrivacyControl", {
    get() {
      throw new Error("blocked by privacy extension");
    },
    enumerable: true,
  });
  assert.equal(isGlobalPrivacyControlEnabled(hostileNav as { globalPrivacyControl?: unknown }), true);
});

test("isCategoryAllowed: throwing global navigator.globalPrivacyControl fails safe for marketing without throwing", () => {
  const originalDesc = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const hostileNav = {};
  Object.defineProperty(hostileNav, "globalPrivacyControl", {
    get() {
      throw new Error("getter threw");
    },
    configurable: true,
  });
  Object.defineProperty(globalThis, "navigator", {
    value: hostileNav,
    configurable: true,
    writable: true,
  });
  try {
    assert.equal(isGlobalPrivacyControlEnabled(), true);
    assert.equal(
      isCategoryAllowed("marketing", { mode: "opt_out", stored: makeStored({ marketing: true }) }),
      false
    );
    assert.equal(
      isCategoryAllowed("analytics", { mode: "opt_out", stored: makeStored({ analytics: true }) }),
      true
    );
  } finally {
    if (originalDesc) {
      Object.defineProperty(globalThis, "navigator", originalDesc);
    } else {
      delete (globalThis as Record<string, unknown>).navigator;
    }
  }
});

test("OPT_IN_COUNTRIES: exact 39-code parity (30 EEA + 7 outermost/Aland + GB + CH)", () => {
  const expected = [
    "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE",
    "GR", "HU", "IS", "IE", "IT", "LV", "LI", "LT", "LU", "MT", "NL",
    "NO", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
    "AX", "GF", "GP", "MF", "MQ", "RE", "YT",
    "GB", "CH",
  ];
  assert.equal(OPT_IN_COUNTRIES.length, 39);
  assert.equal(new Set(OPT_IN_COUNTRIES).size, 39);
  assert.deepEqual([...OPT_IN_COUNTRIES].sort(), [...expected].sort());

  for (const code of expected) {
    assert.equal(isOptInConsentCountry(code), true, `expected ${code} to be opt-in`);
    assert.equal(resolveConsentMode(code), "opt_in", `expected ${code} to resolve to opt_in`);
  }
  assert.equal(normalizeGeoCountry("uk"), "GB");
  assert.equal(isOptInConsentCountry("UK"), true);
  assert.equal(resolveConsentMode("UK"), "opt_in");

  for (const code of ["US", "IN", "CA", "AU", "JP", "SG", "BR"]) {
    assert.equal(isOptInConsentCountry(code), false, `expected ${code} to be opt-out`);
    assert.equal(resolveConsentMode(code), "opt_out", `expected ${code} to resolve to opt_out`);
  }

  for (const bad of ["", "  ", "XX", "T1", "EU", "AP", "A1", "A2", "O1", "ZZ", "USA", null, undefined, 123]) {
    assert.equal(normalizeGeoCountry(bad), REGION_UNKNOWN);
    assert.equal(isOptInConsentCountry(bad), true);
    assert.equal(resolveConsentMode(bad), "opt_in");
  }
});

test("resolveConsentModeFromHeaders: trusted geo, upstream opt_in proxy hop, and fail-closed", () => {
  assert.equal(resolveConsentModeFromHeaders(makeHeaders({ "x-vercel-ip-country": "US" })), "opt_out");
  assert.equal(resolveConsentModeFromHeaders(makeHeaders({ "cf-ipcountry": "IN" })), "opt_out");
  assert.equal(resolveConsentModeFromHeaders(makeHeaders({ "x-vercel-ip-country": "DE" })), "opt_in");
  assert.equal(resolveConsentModeFromHeaders(makeHeaders({ "x-vercel-ip-country": "RE" })), "opt_in");
  assert.equal(resolveConsentModeFromHeaders(makeHeaders({ "x-vercel-ip-country": "AX" })), "opt_in");

  assert.equal(
    resolveConsentModeFromHeaders(
      makeHeaders({
        [UPSTREAM_CONSENT_MODE_HEADER]: "opt_in",
        "x-vercel-ip-country": "US",
      })
    ),
    "opt_in"
  );

  assert.equal(
    readTrustedPlatformGeoCountry(
      makeHeaders({ "x-vercel-ip-country": "US", "cf-ipcountry": "FR" })
    ),
    "FR"
  );
  assert.equal(
    readTrustedPlatformGeoCountry(
      makeHeaders({ "x-vercel-ip-country": "US", "cf-ipcountry": "XX" })
    ),
    null
  );
  assert.equal(resolveConsentModeFromHeaders(makeHeaders({})), "opt_in");
});

test("parseConsentModeCookie & parseStoredConsent: fail closed on missing, malformed, legacy, or expired", () => {
  assert.equal(parseConsentModeCookie(`${CONSENT_MODE_COOKIE}=opt_out`), "opt_out");
  assert.equal(parseConsentModeCookie(`foo=1; ${CONSENT_MODE_COOKIE}=opt_in; bar=2`), "opt_in");
  assert.equal(parseConsentModeCookie(""), "opt_in");
  assert.equal(parseConsentModeCookie(null), "opt_in");
  assert.equal(parseConsentModeCookie(`${CONSENT_MODE_COOKIE}=%E0%A4%A`), "opt_in");

  const now = Date.parse("2026-12-10T00:00:00.000Z");
  const validRaw = JSON.stringify({
    version: 1,
    necessary: true,
    analytics: true,
    marketing: false,
    functional: true,
    updatedAt: "2026-12-01T00:00:00.000Z",
  });
  const parsed = parseStoredConsent(validRaw, now);
  assert.ok(parsed);
  assert.equal(parsed.analytics, true);
  assert.equal(parsed.marketing, false);

  const expiredRaw = JSON.stringify({
    version: 1,
    necessary: true,
    analytics: true,
    marketing: true,
    functional: true,
    updatedAt: new Date(now - CONSENT_TTL_MS - 1000).toISOString(),
  });
  assert.equal(parseStoredConsent(expiredRaw, now), null);
  assert.equal(parseStoredConsent("accepted", now), null);
  assert.equal(parseStoredConsent("{bad json", now), null);
  assert.equal(CONSENT_STORAGE_KEY, "cookieConsent");
});

test("isCategoryAllowed & getDefaultModalChoices: GPC overrides marketing everywhere", () => {
  const allGranted = makeStored({ analytics: true, marketing: true, functional: true });
  const analyticsOnly = makeStored({ analytics: true, marketing: false, functional: false });

  assert.equal(isCategoryAllowed("marketing", { mode: "opt_out", stored: null, gpc: true, doNotSellOrShare: false }), false);
  assert.equal(isCategoryAllowed("marketing", { mode: "opt_out", stored: allGranted, gpc: true, doNotSellOrShare: false }), false);
  assert.equal(isCategoryAllowed("marketing", { mode: "opt_in", stored: allGranted, gpc: true, doNotSellOrShare: false }), false);

  assert.equal(isCategoryAllowed("necessary", { mode: "opt_in", stored: null, gpc: true, doNotSellOrShare: false }), true);
  assert.equal(isCategoryAllowed("analytics", { mode: "opt_out", stored: null, gpc: true, doNotSellOrShare: false }), true);
  assert.equal(isCategoryAllowed("functional", { mode: "opt_out", stored: null, gpc: true, doNotSellOrShare: false }), true);
  assert.equal(isCategoryAllowed("analytics", { mode: "opt_in", stored: allGranted, gpc: true, doNotSellOrShare: false }), true);

  assert.deepEqual(getDefaultModalChoices("opt_out", null, true, false), {
    analytics: true,
    marketing: false,
    functional: true,
  });
  assert.deepEqual(getDefaultModalChoices("opt_in", allGranted, true, false), {
    analytics: true,
    marketing: false,
    functional: true,
  });

  assert.equal(isCategoryAllowed("marketing", { mode: "opt_out", stored: null, gpc: false, doNotSellOrShare: false }), true);
  assert.equal(isCategoryAllowed("marketing", { mode: "opt_out", stored: analyticsOnly, gpc: false, doNotSellOrShare: false }), false);
  assert.equal(isCategoryAllowed("marketing", { mode: "opt_in", stored: null, gpc: false, doNotSellOrShare: false }), false);
  assert.equal(isCategoryAllowed("marketing", { mode: "opt_in", stored: analyticsOnly, gpc: false, doNotSellOrShare: false }), false);
  assert.equal(isCategoryAllowed("marketing", { mode: "opt_in", stored: allGranted, gpc: false, doNotSellOrShare: false }), true);
  assert.equal(isCategoryAllowed("analytics", { mode: "opt_in", stored: analyticsOnly, gpc: false, doNotSellOrShare: false }), true);
});

test("Do Not Sell or Share cookie contract, duplicate-entry scan, dual clear strings, and optOutOfSaleOrSharing", () => {
  assert.equal(DO_NOT_SELL_SHARE_COOKIE, "keploy_do_not_sell_share");
  assert.equal(isKeployDomainHost("keploy.io"), true);
  assert.equal(isKeployDomainHost("app.keploy.io"), true);
  assert.equal(isKeployDomainHost("KEPLOY.IO:443"), true);
  assert.equal(isKeployDomainHost("notkeploy.io"), false);
  assert.equal(isKeployDomainHost("localhost"), false);

  // Duplicate cookie scan fails closed across host-only and domain entries
  assert.equal(parseDoNotSellOrShareCookie("keploy_do_not_sell_share=1"), true);
  assert.equal(parseDoNotSellOrShareCookie("a=1; keploy_do_not_sell_share=1; b=2"), true);
  assert.equal(
    parseDoNotSellOrShareCookie("keploy_do_not_sell_share=0; keploy_do_not_sell_share=1"),
    true
  );
  assert.equal(
    parseDoNotSellOrShareCookie("keploy_do_not_sell_share=; keploy_do_not_sell_share=1"),
    true
  );
  assert.equal(parseDoNotSellOrShareCookie("keploy_do_not_sell_share=0"), false);
  assert.equal(parseDoNotSellOrShareCookie("keploy_do_not_sell_share=true"), false);
  assert.equal(parseDoNotSellOrShareCookie(""), false);
  assert.equal(parseDoNotSellOrShareCookie(null), false);

  assert.equal(isDoNotSellOrShareEnabled("keploy_do_not_sell_share=1"), true);
  assert.equal(isDoNotSellOrShareEnabled("keploy_consent_mode=opt_out"), false);

  assert.equal(
    buildDoNotSellOrShareCookieString(true, { hostname: "keploy.io", protocol: "https:" }),
    "keploy_do_not_sell_share=1; Path=/; Max-Age=31536000; SameSite=Lax; Domain=.keploy.io; Secure"
  );
  assert.equal(
    buildDoNotSellOrShareCookieString(true, { hostname: "app.keploy.io", protocol: "https:" }),
    "keploy_do_not_sell_share=1; Path=/; Max-Age=31536000; SameSite=Lax; Domain=.keploy.io; Secure"
  );
  assert.equal(
    buildDoNotSellOrShareCookieString(true, { hostname: "localhost", protocol: "http:" }),
    "keploy_do_not_sell_share=1; Path=/; Max-Age=31536000; SameSite=Lax"
  );

  // Explicit opt-in clear expires BOTH host-only and Domain=.keploy.io with Max-Age=0 + Expires epoch
  assert.deepEqual(
    buildDoNotSellOrShareClearCookieStrings({ hostname: "keploy.io", protocol: "https:" }),
    [
      "keploy_do_not_sell_share=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax; Secure",
      "keploy_do_not_sell_share=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax; Domain=.keploy.io; Secure",
    ]
  );
  assert.deepEqual(
    buildDoNotSellOrShareClearCookieStrings({ hostname: "localhost", protocol: "http:" }),
    [
      "keploy_do_not_sell_share=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax",
    ]
  );

  // Cookie banner suppression respects CCPA opt-out in opt-out regions
  assert.equal(shouldShowCookieBanner("opt_out", null, true), false);
  assert.equal(shouldShowCookieBanner("opt_out", null, false), true);
  assert.equal(shouldShowCookieBanner("opt_out", makeStored(), false), false);
  assert.equal(shouldShowCookieBanner("opt_in", null, false), true);
  assert.equal(shouldShowCookieBanner("opt_in", null, true), true);
  assert.equal(shouldShowCookieBanner("opt_in", makeStored(), true), false);

  // Explicit marketing opt-in clears DNSS only from the preferences modal when GPC is inactive
  assert.equal(shouldClearDoNotSellOrShareOnOptIn(true, false, true), true);
  assert.equal(shouldClearDoNotSellOrShareOnOptIn(true, false, false), false);
  assert.equal(shouldClearDoNotSellOrShareOnOptIn(true, false), false);
  assert.equal(shouldClearDoNotSellOrShareOnOptIn(true, true, true), false);
  assert.equal(shouldClearDoNotSellOrShareOnOptIn(false, false, true), false);
  assert.equal(shouldClearDoNotSellOrShareOnOptIn(false, true, true), false);

  // optOutOfSaleOrSharing with stored === null never fabricates analytics:true or functional:true
  const emptyStore = makeMemoryStorage();
  const resNoStored = optOutOfSaleOrSharing(emptyStore);
  assert.equal(resNoStored.prefs, null);
  assert.equal(
    emptyStore.getItem(CONSENT_STORAGE_KEY),
    null,
    "optOutOfSaleOrSharing must not fabricate cookieConsent when none was stored"
  );

  // Travelling to EEA after DNSS opt-out with no stored consent keeps analytics & functional false
  assert.equal(
    isCategoryAllowed("analytics", { mode: "opt_in", stored: null, gpc: false, doNotSellOrShare: true }),
    false
  );
  assert.equal(
    isCategoryAllowed("functional", { mode: "opt_in", stored: null, gpc: false, doNotSellOrShare: true }),
    false
  );
  assert.equal(
    isCategoryAllowed("marketing", { mode: "opt_out", stored: null, gpc: false, doNotSellOrShare: true }),
    false
  );

  // When stored preferences exist, optOutOfSaleOrSharing preserves analytics, functional, and original updatedAt
  const originalUpdatedAt = new Date(Date.now() - 200 * 86400000).toISOString();
  const existingStore = makeMemoryStorage({
    [CONSENT_STORAGE_KEY]: JSON.stringify(
      makeStored({
        analytics: true,
        marketing: true,
        functional: false,
        updatedAt: originalUpdatedAt,
      })
    ),
  });
  const resExisting = optOutOfSaleOrSharing(existingStore);
  assert.ok(resExisting.prefs);
  assert.equal(resExisting.prefs.analytics, true);
  assert.equal(resExisting.prefs.marketing, false);
  assert.equal(resExisting.prefs.functional, false);
  assert.equal(resExisting.prefs.updatedAt, originalUpdatedAt);
  const savedAfter = parseStoredConsent(
    existingStore.getItem(CONSENT_STORAGE_KEY),
    Date.now()
  );
  assert.ok(savedAfter);
  assert.equal(savedAfter.analytics, true);
  assert.equal(savedAfter.marketing, false);
  assert.equal(savedAfter.functional, false);
  assert.equal(savedAfter.updatedAt, originalUpdatedAt);

  // DNSS overrides marketing everywhere, including stored marketing: true and default modal choices with no record
  const allGranted = makeStored({ analytics: true, marketing: true, functional: true });
  assert.equal(
    isCategoryAllowed("marketing", { mode: "opt_out", stored: allGranted, gpc: false, doNotSellOrShare: true }),
    false
  );
  assert.equal(
    isCategoryAllowed("marketing", { mode: "opt_in", stored: allGranted, gpc: false, doNotSellOrShare: true }),
    false
  );
  assert.deepEqual(getDefaultModalChoices("opt_out", allGranted, false, true), {
    analytics: true,
    marketing: false,
    functional: true,
  });
  assert.deepEqual(getDefaultModalChoices("opt_out", null, false, true), {
    analytics: true,
    marketing: false,
    functional: true,
  });
});

test("setDoNotSellOrShareOptOut writes Domain=.keploy.io and Secure on keploy.io hosts", () => {
  const originalDocDesc = Object.getOwnPropertyDescriptor(globalThis, "document");
  const originalWinDesc = Object.getOwnPropertyDescriptor(globalThis, "window");
  const writtenCookies: string[] = [];

  Object.defineProperty(globalThis, "document", {
    value: {
      get cookie() {
        return writtenCookies[writtenCookies.length - 1] || "";
      },
      set cookie(val: string) {
        writtenCookies.push(val);
      },
    },
    configurable: true,
  });
  Object.defineProperty(globalThis, "window", {
    value: {
      location: { hostname: "keploy.io", protocol: "https:" },
      dispatchEvent: () => true,
    },
    configurable: true,
  });

  try {
    setDoNotSellOrShareOptOut(true);
    assert.equal(writtenCookies.length, 1);
    assert.equal(
      writtenCookies[0],
      "keploy_do_not_sell_share=1; Path=/; Max-Age=31536000; SameSite=Lax; Domain=.keploy.io; Secure"
    );

    writtenCookies.length = 0;
    setDoNotSellOrShareOptOut(false);
    assert.equal(writtenCookies.length, 2);
    assert.ok(writtenCookies.some((c) => !c.includes("Domain=.keploy.io") && c.includes("Max-Age=0")));
    assert.ok(writtenCookies.some((c) => c.includes("Domain=.keploy.io") && c.includes("Max-Age=0")));
  } finally {
    if (originalDocDesc) {
      Object.defineProperty(globalThis, "document", originalDocDesc);
    } else {
      delete (globalThis as Record<string, unknown>).document;
    }
    if (originalWinDesc) {
      Object.defineProperty(globalThis, "window", originalWinDesc);
    } else {
      delete (globalThis as Record<string, unknown>).window;
    }
  }
});

test("gtag-privacy: Consent Mode v2, universal RDP, allow_ad_personalization_signals: false, live updates, and cross-tab revocation", () => {
  assert.deepEqual(buildGtagConsentPayload(false, true), {
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
    analytics_storage: "granted",
  });
  assert.deepEqual(buildGtagConsentPayload(true, true), {
    ad_storage: "granted",
    ad_user_data: "granted",
    ad_personalization: "granted",
    analytics_storage: "granted",
  });
  assert.deepEqual(buildGtagConfigParams(false), {
    restricted_data_processing: true,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
  });
  assert.deepEqual(buildGtagConfigParams(true), {
    restricted_data_processing: true,
    allow_google_signals: true,
    allow_ad_personalization_signals: false,
  });

  // US + GPC
  const gpcWin: GtagPrivacyWindow = {};
  assert.equal(
    syncGtagPrivacyConfig(true, { win: gpcWin, nav: { globalPrivacyControl: true }, cookieHeader: "" }),
    false
  );
  const gpcRows = (gpcWin.dataLayer || []).map((entry) => Array.from(entry as ArrayLike<unknown>));
  assert.deepEqual(gpcRows[0], [
    "consent",
    "default",
    {
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
      analytics_storage: "granted",
    },
  ]);
  assert.deepEqual(gpcRows[1], ["set", "restricted_data_processing", true]);

  // US + DNSS cookie
  const dnssWin: GtagPrivacyWindow = {};
  assert.equal(
    syncGtagPrivacyConfig(true, {
      win: dnssWin,
      nav: { globalPrivacyControl: false },
      cookieHeader: "keploy_do_not_sell_share=1",
    }),
    false
  );
  const dnssRows = (dnssWin.dataLayer || []).map((entry) => Array.from(entry as ArrayLike<unknown>));
  assert.equal((dnssRows[0][2] as Record<string, string>).ad_storage, "denied");

  // EEA analytics-only -> opt into marketing (without GPC/DNSS)
  const eeaWin: GtagPrivacyWindow = {};
  assert.equal(
    syncGtagPrivacyConfig(false, { win: eeaWin, nav: { globalPrivacyControl: false }, cookieHeader: "" }),
    false
  );
  assert.equal(
    syncGtagPrivacyConfig(true, { win: eeaWin, nav: { globalPrivacyControl: false }, cookieHeader: "" }),
    true
  );
  const eeaRows = (eeaWin.dataLayer || []).map((entry) => Array.from(entry as ArrayLike<unknown>));
  assert.equal(eeaRows.filter((r) => r[0] === "consent" && r[1] === "default").length, 1);
  assert.equal(eeaRows.filter((r) => r[0] === "config").length, 0);
  assert.deepEqual(eeaRows[4], [
    "consent",
    "update",
    {
      ad_storage: "granted",
      ad_user_data: "granted",
      ad_personalization: "granted",
      analytics_storage: "granted",
    },
  ]);

  // Cross-tab analytics revocation denies analytics_storage and ad_storage
  const revWin: GtagPrivacyWindow = {};
  syncGtagPrivacyConfig(true, { analyticsAllowed: true, win: revWin, nav: { globalPrivacyControl: false }, cookieHeader: "" });
  syncGtagPrivacyConfig(false, { analyticsAllowed: false, win: revWin, nav: { globalPrivacyControl: false }, cookieHeader: "" });
  const revRows = (revWin.dataLayer || []).map((entry) => Array.from(entry as ArrayLike<unknown>));
  const revUpdate = revRows.find((r) => r[0] === "consent" && r[1] === "update");
  assert.ok(revUpdate);
  assert.deepEqual(revUpdate[2], {
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
    analytics_storage: "denied",
  });
});

test("buildGtagBootstrapScript: executes safely under GPC, DNSS cookie, throwing getters, and non-GPC", () => {
  const runSnippet = (adsAllowed: boolean, nav: unknown, doc: unknown = { cookie: "" }) => {
    const sandbox: Record<string, unknown> = {
      navigator: nav,
      document: doc,
      Date,
    };
    sandbox.window = sandbox;
    const code = buildGtagBootstrapScript(GA_TRACKING_ID, adsAllowed);
    vm.runInNewContext(code, sandbox);
    return ((sandbox.dataLayer as unknown[]) || []).map((entry) =>
      JSON.parse(JSON.stringify(Array.from(entry as ArrayLike<unknown>)))
    );
  };

  const gpcRows = runSnippet(true, { globalPrivacyControl: true });
  assert.deepEqual(gpcRows[0], [
    "consent",
    "default",
    {
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
      analytics_storage: "granted",
    },
  ]);
  assert.deepEqual(gpcRows[1], ["set", "restricted_data_processing", true]);
  assert.equal(gpcRows[2][0], "js");
  assert.deepEqual(gpcRows[3], [
    "config",
    GA_TRACKING_ID,
    {
      restricted_data_processing: true,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
    },
  ]);

  const dnssRows = runSnippet(
    true,
    { globalPrivacyControl: false },
    { cookie: "foo=1; keploy_do_not_sell_share=1; bar=2" }
  );
  assert.equal((dnssRows[0][2] as Record<string, string>).ad_storage, "denied");
  assert.equal((dnssRows[3][2] as Record<string, boolean>).allow_google_signals, false);

  const throwingNav = {};
  Object.defineProperty(throwingNav, "globalPrivacyControl", {
    get() {
      throw new Error("hostile getter");
    },
  });
  const throwingRows = runSnippet(true, throwingNav);
  assert.equal((throwingRows[0][2] as Record<string, string>).ad_storage, "denied");
  assert.equal((throwingRows[3][2] as Record<string, boolean>).allow_google_signals, false);
  assert.equal((throwingRows[3][2] as Record<string, boolean>).restricted_data_processing, true);
  assert.equal((throwingRows[3][2] as Record<string, boolean>).allow_ad_personalization_signals, false);

  const throwingDoc = {};
  Object.defineProperty(throwingDoc, "cookie", {
    get() {
      throw new Error("cookie read blocked");
    },
  });
  const throwingDocRows = runSnippet(true, { globalPrivacyControl: false }, throwingDoc);
  assert.equal((throwingDocRows[0][2] as Record<string, string>).ad_storage, "denied");
  assert.equal((throwingDocRows[3][2] as Record<string, boolean>).allow_google_signals, false);

  const usRows = runSnippet(true, { globalPrivacyControl: false }, { cookie: "keploy_consent_mode=opt_out" });
  assert.equal((usRows[0][2] as Record<string, string>).ad_storage, "granted");
  assert.deepEqual(usRows[3], [
    "config",
    GA_TRACKING_ID,
    {
      restricted_data_processing: true,
      allow_google_signals: true,
      allow_ad_personalization_signals: false,
    },
  ]);
});

test("middleware isNextDataRequest: skips Next.js data/RSC/non-document requests", () => {
  assert.equal(
    isNextDataRequest({
      headers: makeHeaders({ "x-nextjs-data": "1" }) as unknown as Headers,
      nextUrl: { pathname: "/blog/_next/data/build/index.json" } as any,
      url: "https://keploy.io/blog/_next/data/build/index.json",
    }),
    true
  );
  assert.equal(
    isNextDataRequest({
      headers: makeHeaders({ rsc: "1" }) as unknown as Headers,
      nextUrl: { pathname: "/blog" } as any,
      url: "https://keploy.io/blog",
    }),
    true
  );
  assert.equal(
    isNextDataRequest({
      headers: makeHeaders({ "sec-fetch-dest": "empty" }) as unknown as Headers,
      nextUrl: { pathname: "/blog" } as any,
      url: "https://keploy.io/blog",
    }),
    true
  );
  assert.equal(
    isNextDataRequest({
      headers: makeHeaders({ "sec-fetch-dest": "document" }) as unknown as Headers,
      nextUrl: { pathname: "/blog" } as any,
      url: "https://keploy.io/blog",
    }),
    false
  );
});

test("structural privacy guards: no LinkedIn noscript, unused Adslot deleted, scoped DNSS copy, focus trap, and CookieBanner opt-in clear", () => {
  const liSrc = fs.readFileSync(
    path.resolve(__dirname, "../../components/LinkedInInsightScript.tsx"),
    "utf8"
  );
  assert.equal(liSrc.includes("px.ads.linkedin.com"), false);
  assert.equal(liSrc.includes("<noscript"), false);
  assert.ok(liSrc.includes('useCategoryConsent("marketing")'));
  assert.ok(liSrc.includes('isCategoryAllowed("marketing")'));

  // Unused Adslot.tsx must remain removed
  assert.equal(
    fs.existsSync(path.resolve(__dirname, "../../components/Adslot.tsx")),
    false,
    "unused Adslot.tsx must remain removed"
  );

  // Footer mounts both Cookie settings and DoNotSellOrShareControl
  const footerSrc = fs.readFileSync(
    path.resolve(__dirname, "../../components/footer.tsx"),
    "utf8"
  );
  assert.ok(footerSrc.includes("footer-cookie-settings"));
  assert.ok(footerSrc.includes("DoNotSellOrShareControl"));

  // Scoped DNSS copy (no blanket 'active across keploy.io', no app.keploy.io, no Google Ads claim)
  const dnssSrc = fs.readFileSync(
    path.resolve(__dirname, "../../components/DoNotSellOrShareControl.tsx"),
    "utf8"
  );
  assert.ok(dnssSrc.includes("Do Not Sell or Share My Personal Information"));
  assert.ok(dnssSrc.includes("optOutOfSaleOrSharing()"));
  assert.ok(dnssSrc.includes('aria-haspopup="dialog"'));
  assert.ok(dnssSrc.includes("https://keploy.io/legal/CCPA"));
  assert.ok(dnssSrc.includes("LinkedIn Insight Tag and Apollo"));
  assert.equal(dnssSrc.includes("Google Ads"), false);
  assert.equal(dnssSrc.includes("active across keploy.io"), false);
  assert.equal(dnssSrc.includes("app.keploy.io"), false);

  // CookieBanner clears DNSS only on explicit marketing opt-in when GPC is inactive
  const bannerSrc = fs.readFileSync(
    path.resolve(__dirname, "../../components/CookieBanner.tsx"),
    "utf8"
  );
  assert.ok(bannerSrc.includes("shouldClearDoNotSellOrShareOnOptIn"));
  assert.ok(bannerSrc.includes("setDoNotSellOrShareOptOut(false)"));
});

test("sendBlogLead: forwards dnss: true when Do Not Sell or Share cookie is active and omits it otherwise", async () => {
  const originalTelemetryUrl = process.env.NEXT_PUBLIC_TELEMETRY_URL;
  const originalFetch = global.fetch;
  const originalDocDesc = Object.getOwnPropertyDescriptor(globalThis, "document");
  const sentBodies: Array<Record<string, unknown>> = [];

  process.env.NEXT_PUBLIC_TELEMETRY_URL = "https://telemetry.keploy.io";
  global.fetch = (async (_url: unknown, init?: RequestInit) => {
    sentBodies.push(JSON.parse(String(init?.body || "{}")));
    return { ok: true, status: 200, statusText: "OK" } as Response;
  }) as typeof fetch;

  const sampleLead = {
    email: "reader@keploy.io",
    name: "Reader",
    company: "Keploy",
    source: "blog-newsletter",
    page: "https://keploy.io/blog/technology/test-post",
    assetType: "newsletter",
    recaptchaToken: "tok",
  };

  try {
    // 1. With keploy_do_not_sell_share=1 cookie -> dnss: true
    Object.defineProperty(globalThis, "document", {
      value: { cookie: "keploy_consent_mode=opt_out; keploy_do_not_sell_share=1" },
      configurable: true,
    });
    sendBlogLead(sampleLead);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(sentBodies.length, 1);
    assert.equal(sentBodies[0].dnss, true);
    assert.equal(sentBodies[0].email, "reader@keploy.io");

    // 2. Without keploy_do_not_sell_share=1 cookie -> dnss omitted
    Object.defineProperty(globalThis, "document", {
      value: { cookie: "keploy_consent_mode=opt_out" },
      configurable: true,
    });
    sendBlogLead(sampleLead);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(sentBodies.length, 2);
    assert.equal("dnss" in sentBodies[1], false);

    // 3. Without document (SSR/Node) -> does not throw and omits dnss
    delete (globalThis as Record<string, unknown>).document;
    sendBlogLead(sampleLead);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(sentBodies.length, 3);
    assert.equal("dnss" in sentBodies[2], false);

    // 4. Throwing document.cookie getter -> fails closed with dnss: true
    const hostileDoc = {};
    Object.defineProperty(hostileDoc, "cookie", {
      get() {
        throw new Error("cookie access blocked");
      },
      configurable: true,
    });
    Object.defineProperty(globalThis, "document", {
      value: hostileDoc,
      configurable: true,
    });
    sendBlogLead(sampleLead);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(sentBodies.length, 4);
    assert.equal(sentBodies[3].dnss, true);
  } finally {
    global.fetch = originalFetch;
    if (originalTelemetryUrl === undefined) {
      delete process.env.NEXT_PUBLIC_TELEMETRY_URL;
    } else {
      process.env.NEXT_PUBLIC_TELEMETRY_URL = originalTelemetryUrl;
    }
    if (originalDocDesc) {
      Object.defineProperty(globalThis, "document", originalDocDesc);
    } else {
      delete (globalThis as Record<string, unknown>).document;
    }
  }
});
