import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { isNextDataRequest, middleware } from "../../middleware";
import {
  CONSENT_CHANGE_EVENT,
  CONSENT_MODE_COOKIE,
  CONSENT_SCHEMA_VERSION,
  CONSENT_STORAGE_KEY,
  CONSENT_TTL_DAYS,
  CONSENT_TTL_MS,
  OPT_IN_COUNTRIES,
  REGION_UNKNOWN,
  SEC_GPC_COOKIE,
  UPSTREAM_CONSENT_MODE_HEADER,
  getDefaultModalChoices,
  hasRevokedAnyCategory,
  isCategoryAllowed,
  isOptInConsentCountry,
  normalizeGeoCountry,
  parseConsentModeCookie,
  parseStoredConsent,
  readStoredConsent,
  readTrustedPlatformGeoCountry,
  resolveConsentMode,
  resolveConsentModeFromHeaders,
  saveConsentPreferences,
  subscribeConsentChange,
} from "../../lib/cookie-consent";

function makeHeaders(map: Record<string, string>): Pick<Headers, "get"> {
  const lower = new Map<string, string>();
  for (const [k, v] of Object.entries(map)) {
    lower.set(k.toLowerCase(), v);
  }
  return {
    get(name: string) {
      return lower.get(name.toLowerCase()) ?? null;
    },
  };
}

function makeStorage(initial: Record<string, string> = {}) {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key: string) {
      return data.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      data.set(key, value);
    },
  };
}

describe("blog-website cookie-consent core", () => {
  let savedOptInRegions: string | undefined;
  beforeEach(() => {
    savedOptInRegions = process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS;
  });
  afterEach(() => {
    if (savedOptInRegions === undefined) delete process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS;
    else process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS = savedOptInRegions;
  });

  it("requires explicit opt-in for all 39 EEA, EU outermost regions, UK, and Switzerland codes", () => {
    assert.equal(OPT_IN_COUNTRIES.length, 39);
    for (const code of OPT_IN_COUNTRIES) {
      assert.equal(isOptInConsentCountry(code), true);
      assert.equal(resolveConsentMode(code, "EEA_UK_CH"), "opt_in");
    }
    for (const outermost of ["AX", "GF", "GP", "MF", "MQ", "RE", "YT"]) {
      assert.equal(isOptInConsentCountry(outermost), true);
    }
    assert.equal(normalizeGeoCountry("UK"), "GB");
    assert.equal(resolveConsentMode("US", "EEA_UK_CH"), "opt_out");
    assert.equal(resolveConsentMode("XX", "EEA_UK_CH"), "opt_in");
    assert.equal(resolveConsentMode(undefined, "EEA_UK_CH"), "opt_in");
  });

  it("trusts verified CloudFront-Viewer-Country and x-vercel-ip-country only, drops cf-ipcountry, and fails closed on malformed or duplicate mode cookies", () => {
    assert.equal(resolveConsentModeFromHeaders(makeHeaders({}), { optInRegions: "EEA_UK_CH" }), "opt_in");
    assert.equal(
      resolveConsentModeFromHeaders(makeHeaders({ "x-vercel-ip-country": "DE" }), { optInRegions: "EEA_UK_CH" }),
      "opt_in"
    );
    assert.equal(
      resolveConsentModeFromHeaders(makeHeaders({ "x-vercel-ip-country": "US" }), { optInRegions: "EEA_UK_CH" }),
      "opt_out"
    );

    // cf-ipcountry is spoofable and must never be trusted.
    assert.equal(readTrustedPlatformGeoCountry(makeHeaders({ "cf-ipcountry": "US" })), null);
    assert.equal(
      resolveConsentModeFromHeaders(makeHeaders({ "cf-ipcountry": "US" }), { optInRegions: "EEA_UK_CH" }),
      "opt_in"
    );
    assert.equal(
      readTrustedPlatformGeoCountry(makeHeaders({ "x-vercel-ip-country": "", "cf-ipcountry": "US" })),
      null
    );
    assert.equal(
      readTrustedPlatformGeoCountry(makeHeaders({ "x-vercel-ip-country": "US", "cf-ipcountry": "FR" })),
      "US"
    );
    assert.equal(
      resolveConsentModeFromHeaders(makeHeaders({ "x-vercel-ip-country": "T1", "cf-ipcountry": "US" }), {
        optInRegions: "EEA_UK_CH",
      }),
      "opt_in"
    );

    // CloudFront-Viewer-Country is trusted ONLY when trustedCloudFront is true.
    assert.equal(
      readTrustedPlatformGeoCountry(makeHeaders({ "cloudfront-viewer-country": "US" }), {
        trustedCloudFront: false,
      }),
      null
    );
    assert.equal(
      readTrustedPlatformGeoCountry(
        makeHeaders({ "cloudfront-viewer-country": "DE", "x-vercel-ip-country": "US" }),
        { trustedCloudFront: true }
      ),
      "DE"
    );
    assert.equal(
      readTrustedPlatformGeoCountry(
        makeHeaders({ "cloudfront-viewer-country": "", "x-vercel-ip-country": "US" }),
        { trustedCloudFront: true }
      ),
      null
    );

    // Upstream opt_in always wins.
    assert.equal(
      resolveConsentModeFromHeaders(
        makeHeaders({ "x-vercel-ip-country": "US", [UPSTREAM_CONSENT_MODE_HEADER]: "opt_in" }),
        { optInRegions: "EEA_UK_CH" }
      ),
      "opt_in"
    );
    assert.equal(
      resolveConsentModeFromHeaders(
        makeHeaders({ "x-vercel-ip-country": "DE", [UPSTREAM_CONSENT_MODE_HEADER]: "opt_out" }),
        { optInRegions: "EEA_UK_CH" }
      ),
      "opt_in"
    );

    // parseConsentModeCookie scans ALL duplicates with opt_in winning.
    assert.equal(parseConsentModeCookie(`${CONSENT_MODE_COOKIE}=opt_out`), "opt_out");
    assert.equal(
      parseConsentModeCookie(`${CONSENT_MODE_COOKIE}=opt_out; ${CONSENT_MODE_COOKIE}=opt_in`),
      "opt_in"
    );
    assert.equal(
      parseConsentModeCookie(`${CONSENT_MODE_COOKIE}=opt_in; ${CONSENT_MODE_COOKIE}=opt_out`),
      "opt_in"
    );
    assert.equal(parseConsentModeCookie(`${CONSENT_MODE_COOKIE}=opt_outX`), "opt_in");
    assert.equal(parseConsentModeCookie("other=1"), "opt_in");
    assert.equal(parseConsentModeCookie(""), "opt_in");
    assert.equal(parseConsentModeCookie(null), "opt_in");
  });

  it("validates schema v1, expires all-true grants after 12 months while never expiring refusals, detects revocation, and notifies cross-tab listeners", () => {
    const nowMs = Date.parse("2027-06-01T00:00:00.000Z");
    const freshTs = new Date(nowMs - (CONSENT_TTL_MS - 60_000)).toISOString();
    const expiredTs = new Date(nowMs - (CONSENT_TTL_MS + 60_000)).toISOString();
    assert.equal(CONSENT_TTL_DAYS, 365);

    const storage = makeStorage();
    const saved = saveConsentPreferences({ analytics: true, marketing: false, functional: false }, storage);
    assert.equal(saved.version, CONSENT_SCHEMA_VERSION);
    assert.equal(isCategoryAllowed("analytics", { mode: "opt_in", stored: saved, cookieHeader: "" }), true);
    assert.equal(isCategoryAllowed("marketing", { mode: "opt_in", stored: saved, cookieHeader: "" }), false);
    assert.equal(isCategoryAllowed("functional", { mode: "opt_in", stored: saved, cookieHeader: "" }), false);
    assert.equal(isCategoryAllowed("analytics", { mode: "opt_in", stored: null, cookieHeader: "" }), false);
    assert.equal(isCategoryAllowed("analytics", { mode: "opt_out", stored: null, cookieHeader: "" }), true);

    assert.equal(
      parseStoredConsent(
        JSON.stringify({ version: 2, necessary: true, analytics: true, marketing: true, functional: true, updatedAt: freshTs }),
        nowMs
      ),
      null
    );
    assert.equal(
      parseStoredConsent(
        JSON.stringify({ version: 1, necessary: true, analytics: true, marketing: true, functional: true, updatedAt: "  " }),
        nowMs
      ),
      null
    );
    assert.notEqual(
      parseStoredConsent(
        JSON.stringify({ version: 1, necessary: true, analytics: true, marketing: false, functional: false, updatedAt: freshTs }),
        nowMs
      ),
      null
    );
    // All-true grant expires after 365 days.
    assert.equal(
      parseStoredConsent(
        JSON.stringify({ version: 1, necessary: true, analytics: true, marketing: true, functional: true, updatedAt: expiredTs }),
        nowMs
      ),
      null
    );
    // Refusal NEVER expires after 365 days.
    const expiredRefusal = parseStoredConsent(
      JSON.stringify({ version: 1, necessary: true, analytics: false, marketing: false, functional: false, updatedAt: expiredTs }),
      nowMs
    );
    assert.notEqual(expiredRefusal, null);
    assert.equal(expiredRefusal?.analytics, false);
    assert.equal(expiredRefusal?.marketing, false);
    assert.equal(expiredRefusal?.functional, false);

    assert.equal(readStoredConsent(makeStorage({ [CONSENT_STORAGE_KEY]: "custom" })), null);
    assert.equal(normalizeGeoCountry("ZZ"), REGION_UNKNOWN);

    assert.deepEqual(getDefaultModalChoices("opt_in", null, { cookieHeader: "", navigator: {} }), {
      analytics: false,
      marketing: false,
      functional: false,
    });
    assert.deepEqual(getDefaultModalChoices("opt_out", null, { cookieHeader: "", navigator: {} }), {
      analytics: true,
      marketing: true,
      functional: true,
    });
    const storedAllOn = saveConsentPreferences({ analytics: true, marketing: true, functional: true }, storage);
    assert.deepEqual(
      getDefaultModalChoices("opt_in", storedAllOn, { cookieHeader: "", navigator: {} }),
      {
        analytics: true,
        marketing: true,
        functional: true,
      }
    );
    const rejectAll = saveConsentPreferences({ analytics: false, marketing: false, functional: false }, storage);
    assert.equal(isCategoryAllowed("analytics", { mode: "opt_out", stored: rejectAll, cookieHeader: "" }), false);
    assert.equal(isCategoryAllowed("marketing", { mode: "opt_out", stored: rejectAll, cookieHeader: "" }), false);
    assert.equal(isCategoryAllowed("functional", { mode: "opt_out", stored: rejectAll, cookieHeader: "" }), false);
    assert.equal(
      hasRevokedAnyCategory(
        { analytics: true, marketing: false, functional: false },
        { analytics: false, marketing: false, functional: false }
      ),
      true
    );
    assert.equal(
      hasRevokedAnyCategory(
        { analytics: false, marketing: true, functional: false },
        { analytics: false, marketing: false, functional: false }
      ),
      true
    );
    assert.equal(
      hasRevokedAnyCategory(
        { analytics: false, marketing: false, functional: true },
        { analytics: false, marketing: false, functional: false }
      ),
      true
    );

    const listeners = new Map<string, Set<(e: unknown) => void>>();
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      addEventListener(type: string, fn: (e: unknown) => void) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn);
      },
      removeEventListener(type: string, fn: (e: unknown) => void) {
        listeners.get(type)?.delete(fn);
      },
    };
    try {
      let count = 0;
      const unsub = subscribeConsentChange(() => {
        count += 1;
      });
      listeners.get(CONSENT_CHANGE_EVENT)?.forEach((fn) => fn({}));
      listeners.get("storage")?.forEach((fn) => fn({ key: CONSENT_STORAGE_KEY }));
      listeners.get("storage")?.forEach((fn) => fn({ key: null }));
      listeners.get("storage")?.forEach((fn) => fn({ key: "other" }));
      assert.equal(count, 3);
      unsub();
    } finally {
      if (prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
      else (globalThis as { window?: unknown }).window = prevWindow;
    }
  });
});

describe("blog-website middleware consent cookie handling", () => {
  let savedOptInRegions: string | undefined;
  beforeEach(() => {
    savedOptInRegions = process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS;
  });
  afterEach(() => {
    if (savedOptInRegions === undefined) delete process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS;
    else process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS = savedOptInRegions;
  });

  it("enforces global default-on (NONE), single writer rule, no-store on Set-Cookie/GPC (ignoring DNT), and dormant EEA_UK_CH geo hook", async () => {
    const prevSecret = process.env.CLOUDFRONT_ORIGIN_SECRET;
    const prevRegions = process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS;
    delete process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS;
    process.env.CLOUDFRONT_ORIGIN_SECRET = "unit-test-origin-secret";
    try {
      // Default (unset -> NONE): standalone DE hit writes opt_out + private, no-store.
      const defaultDeReq = new NextRequest("https://keploy.io/blog", {
        headers: { "x-vercel-ip-country": "DE" },
      });
      assert.equal(isNextDataRequest(defaultDeReq), false);
      const defaultDeRes = await middleware(defaultDeReq);
      assert.equal(defaultDeRes.cookies.get(CONSENT_MODE_COOKIE)?.value, "opt_out");
      assert.equal(
        defaultDeRes.headers.get("cache-control"),
        "private, no-store, no-cache, must-revalidate"
      );

      // Single writer rule (I1): when upstream header is present, skip writing keploy_consent_mode.
      const hopReq = new NextRequest("https://keploy.io/blog", {
        headers: {
          "x-vercel-ip-country": "US",
          [UPSTREAM_CONSENT_MODE_HEADER]: "opt_in",
        },
      });
      const hopRes = await middleware(hopReq);
      assert.equal(hopRes.cookies.get(CONSENT_MODE_COOKIE), undefined);
      assert.equal(hopRes.headers.get("set-cookie"), null);
      assert.equal(hopRes.headers.get("cache-control"), null);

      // Standalone returning visitor whose incoming keploy_consent_mode matches emits ZERO Set-Cookie.
      const returningUsReq = new NextRequest("https://keploy.io/blog", {
        headers: {
          "x-vercel-ip-country": "US",
          cookie: `${CONSENT_MODE_COOKIE}=opt_out`,
        },
      });
      const returningUsRes = await middleware(returningUsReq);
      assert.equal(returningUsRes.cookies.get(CONSENT_MODE_COOKIE), undefined);
      assert.equal(returningUsRes.headers.get("set-cookie"), null);
      assert.equal(returningUsRes.headers.get("cache-control"), null);

      // Standalone Sec-GPC mirrors to keploy_sec_gpc=1 and forces no-store,
      // while DNT: 1 is ignored (never sets keploy_dnt or triggers no-store).
      const privacyReq = new NextRequest("https://keploy.io/blog", {
        headers: {
          "x-vercel-ip-country": "US",
          "sec-gpc": "1",
          dnt: "1",
        },
      });
      const privacyRes = await middleware(privacyReq);
      assert.equal(privacyRes.cookies.get(SEC_GPC_COOKIE)?.value, "1");
      assert.equal(privacyRes.cookies.get("keploy_dnt"), undefined);
      assert.equal(
        privacyRes.headers.get("cache-control"),
        "private, no-store, no-cache, must-revalidate"
      );

      // Returning visitor sending DNT: 1 alone with matching mode cookie is treated
      // identically to a request with no header (zero Set-Cookie, no forced no-store).
      const dntOnlyReq = new NextRequest("https://keploy.io/blog", {
        headers: {
          "x-vercel-ip-country": "US",
          dnt: "1",
          cookie: `${CONSENT_MODE_COOKIE}=opt_out`,
        },
      });
      const dntOnlyRes = await middleware(dntOnlyReq);
      assert.equal(dntOnlyRes.cookies.get("keploy_dnt"), undefined);
      assert.equal(dntOnlyRes.headers.get("set-cookie"), null);
      assert.equal(dntOnlyRes.headers.get("cache-control"), null);

      // Dormant EEA_UK_CH hook: enforces regional opt_in + verified CloudFront geo.
      process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS = "EEA_UK_CH";

      const deReq = new NextRequest("https://keploy.io/blog", {
        headers: { "x-vercel-ip-country": "DE" },
      });
      const deRes = await middleware(deReq);
      assert.equal(deRes.cookies.get(CONSENT_MODE_COOKIE)?.value, "opt_in");
      assert.equal(
        deRes.headers.get("cache-control"),
        "private, no-store, no-cache, must-revalidate"
      );

      // Standalone fresh US hit writes opt_out + private, no-store.
      const usReq = new NextRequest("https://keploy.io/blog", {
        headers: { "x-vercel-ip-country": "US" },
      });
      const usRes = await middleware(usReq);
      assert.equal(usRes.cookies.get(CONSENT_MODE_COOKIE)?.value, "opt_out");
      assert.equal(
        usRes.headers.get("cache-control"),
        "private, no-store, no-cache, must-revalidate"
      );

      // Verified CloudFront-Viewer-Country overrides x-vercel-ip-country (CloudFront PoP).
      const cfVerifiedDeReq = new NextRequest("https://keploy.io/blog", {
        headers: {
          "x-keploy-origin-secret": "unit-test-origin-secret",
          "cloudfront-viewer-country": "DE",
          "x-vercel-ip-country": "US",
        },
      });
      const cfVerifiedDeRes = await middleware(cfVerifiedDeReq);
      assert.equal(cfVerifiedDeRes.cookies.get(CONSENT_MODE_COOKIE)?.value, "opt_in");

      // Unverified CloudFront-Viewer-Country is ignored and fails closed to opt_in.
      const cfSpoofedUsReq = new NextRequest("https://keploy.io/blog", {
        headers: {
          "x-keploy-origin-secret": "wrong-secret",
          "cloudfront-viewer-country": "US",
        },
      });
      const cfSpoofedUsRes = await middleware(cfSpoofedUsReq);
      assert.equal(cfSpoofedUsRes.cookies.get(CONSENT_MODE_COOKIE)?.value, "opt_in");
    } finally {
      if (prevSecret === undefined) delete process.env.CLOUDFRONT_ORIGIN_SECRET;
      else process.env.CLOUDFRONT_ORIGIN_SECRET = prevSecret;
      if (prevRegions === undefined) delete process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS;
      else process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS = prevRegions;
    }
  });

  it("does not write keploy_consent_mode on Next.js data requests even with US geo and no upstream header", async () => {
    const headerDataReq = new NextRequest("https://keploy.io/blog/technology", {
      headers: {
        "x-vercel-ip-country": "US",
        "x-nextjs-data": "1",
      },
    });
    assert.equal(isNextDataRequest(headerDataReq), true);
    const headerDataRes = await middleware(headerDataReq);
    assert.equal(headerDataRes.cookies.get(CONSENT_MODE_COOKIE), undefined);
    assert.equal(headerDataRes.headers.get("set-cookie"), null);

    const pathDataReq = new NextRequest("https://keploy.io/blog/_next/data/build-1/technology.json", {
      headers: { "x-vercel-ip-country": "US" },
    });
    assert.equal(isNextDataRequest(pathDataReq), true);
    const pathDataRes = await middleware(pathDataReq);
    assert.equal(pathDataRes.cookies.get(CONSENT_MODE_COOKIE), undefined);
    assert.equal(pathDataRes.headers.get("set-cookie"), null);

    const headPrefetchReq = new NextRequest("https://keploy.io/blog/technology", {
      method: "HEAD",
      headers: { "x-vercel-ip-country": "US" },
    });
    const headPrefetchRes = await middleware(headPrefetchReq);
    assert.equal(headPrefetchRes.cookies.get(CONSENT_MODE_COOKIE), undefined);
    assert.equal(headPrefetchRes.headers.get("set-cookie"), null);

    assert.equal(
      isNextDataRequest({
        headers: new Headers(),
        nextUrl: { pathname: "/technology", buildId: "build-1" } as unknown as NextRequest["nextUrl"],
        url: "https://keploy.io/blog/technology",
      }),
      true
    );

    for (const headers of [
      { "x-vercel-ip-country": "US", rsc: "1" },
      { "x-vercel-ip-country": "US", "next-router-prefetch": "1" },
      { "x-vercel-ip-country": "US", "next-router-state-tree": "%5B%22%22%5D" },
      { "x-vercel-ip-country": "US", rsc: "1", "next-router-prefetch": "1" },
    ]) {
      const rscReq = new NextRequest("https://keploy.io/blog/technology?_rsc=test1", { headers });
      assert.equal(isNextDataRequest(rscReq), true);
      const rscRes = await middleware(rscReq);
      assert.equal(rscRes.cookies.get(CONSENT_MODE_COOKIE), undefined);
      assert.equal(rscRes.headers.get("set-cookie"), null);
    }
  });
});
