import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import * as consent from "../../lib/cookie-consent";
import { sendBlogLead } from "../../lib/blog-mql";
import { middleware } from "../../middleware";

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
    data,
    getItem(key: string) {
      return data.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      data.set(key, value);
    },
    removeItem(key: string) {
      data.delete(key);
    },
  };
}

function withMockBrowser<T>(
  opts: {
    cookie?: string;
    hostname?: string;
    protocol?: string;
    localStorage?: Record<string, string>;
    navigator?: Record<string, unknown>;
    windowProps?: Record<string, unknown>;
    fetchImpl?: typeof fetch;
  },
  fn: (ctx: {
    cookieWrites: string[];
    storage: ReturnType<typeof makeStorage>;
    setCookie: (next: string) => void;
    dispatchedEvents: string[];
  }) => T
): T {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const prevDocument = (globalThis as { document?: unknown }).document;
  const prevNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const prevFetch = (globalThis as { fetch?: unknown }).fetch;

  let currentCookie = opts.cookie ?? "";
  const cookieWrites: string[] = [];
  const dispatchedEvents: string[] = [];
  const storage = makeStorage(opts.localStorage);

  const mockDocument = {
    get cookie() {
      return currentCookie;
    },
    set cookie(val: string) {
      cookieWrites.push(val);
    },
  };

  const mockWindow = {
    location: {
      hostname: opts.hostname ?? "keploy.io",
      protocol: opts.protocol ?? "https:",
    },
    localStorage: storage,
    dispatchEvent(evt: { type?: string }) {
      dispatchedEvents.push(evt?.type ?? "unknown");
      return true;
    },
    ...(opts.windowProps ?? {}),
  };

  const mockNavigator = opts.navigator ?? {};

  (globalThis as { window?: unknown }).window = mockWindow;
  (globalThis as { document?: unknown }).document = mockDocument;
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    writable: true,
    value: mockNavigator,
  });
  if (opts.fetchImpl) {
    (globalThis as { fetch?: unknown }).fetch = opts.fetchImpl;
  }

  const restore = () => {
    if (prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = prevWindow;

    if (prevDocument === undefined) delete (globalThis as { document?: unknown }).document;
    else (globalThis as { document?: unknown }).document = prevDocument;

    if (prevNavigator) {
      Object.defineProperty(globalThis, "navigator", prevNavigator);
    } else {
      delete (globalThis as { navigator?: unknown }).navigator;
    }

    if (prevFetch === undefined) delete (globalThis as { fetch?: unknown }).fetch;
    else (globalThis as { fetch?: unknown }).fetch = prevFetch;
  };

  let result: T;
  try {
    result = fn({
      cookieWrites,
      storage,
      setCookie: (next: string) => {
        currentCookie = next;
      },
      dispatchedEvents,
    });
  } catch (err) {
    restore();
    throw err;
  }

  if (result && typeof (result as unknown as PromiseLike<unknown>).then === "function") {
    return Promise.resolve(result).finally(restore) as unknown as T;
  }
  restore();
  return result;
}

describe("PR 4 default-on tracking, GPC (DNT ignored), DNSS bit-merge & blog-mql consent", () => {
  let savedOptInRegions: string | undefined;
  beforeEach(() => {
    savedOptInRegions = process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS;
  });
  afterEach(() => {
    if (savedOptInRegions === undefined) delete process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS;
    else process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS = savedOptInRegions;
  });

  it("T1: NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS defaults to NONE on unset/empty, supports dormant EEA_UK_CH hook, and fails closed on invalid non-empty values", async () => {
    assert.equal(typeof consent.resolveCookieOptInRegions, "function", "resolveCookieOptInRegions must exist");
    assert.equal(consent.DEFAULT_COOKIE_OPT_IN_REGIONS, "NONE");
    const prev = process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS;
    try {
      // Unset -> global default-on ("NONE") for every region including EU/EEA/UK/CH and unknown.
      delete process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS;
      assert.equal(consent.resolveCookieOptInRegions(), "NONE");
      assert.equal(consent.resolveCookieOptInRegions(null), "NONE");
      for (const code of ["DE", "FR", "GB", "CH", "US", undefined]) {
        assert.equal(consent.resolveConsentMode(code), "opt_out", `unset env must resolve ${String(code)} to opt_out`);
      }
      assert.equal(consent.getClientConsentMode({ cookieHeader: "" }), "opt_out");
      assert.equal(
        consent.getClientConsentMode({ cookieHeader: `${consent.CONSENT_MODE_COOKIE}=opt_in` }),
        "opt_in",
        "explicit valid opt_in cookie must still be honored under default NONE"
      );

      // Empty string -> "NONE".
      process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS = "";
      assert.equal(consent.resolveCookieOptInRegions(), "NONE");
      assert.equal(consent.resolveCookieOptInRegions(""), "NONE");
      assert.equal(consent.resolveConsentMode("DE"), "opt_out");

      // Explicit "NONE" -> "NONE".
      process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS = "NONE";
      assert.equal(consent.resolveCookieOptInRegions(), "NONE");
      assert.equal(consent.resolveConsentMode("DE"), "opt_out");
      assert.equal(consent.resolveConsentMode(undefined), "opt_out");

      // Explicit dormant "EEA_UK_CH" hook -> EEA/UK/CH/unknown require opt_in, US gets opt_out.
      process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS = "EEA_UK_CH";
      assert.equal(consent.resolveCookieOptInRegions(), "EEA_UK_CH");
      for (const code of ["DE", "FR", "GB", "CH", undefined]) {
        assert.equal(consent.resolveConsentMode(code), "opt_in", `EEA_UK_CH must resolve ${String(code)} to opt_in`);
      }
      assert.equal(consent.resolveConsentMode("US"), "opt_out");
      assert.equal(consent.getClientConsentMode({ cookieHeader: "" }), "opt_in");

      // Unexpected non-empty invalid strings fail closed to "EEA_UK_CH".
      for (const bogus of ["BOGUS", "INVALID", "none", " NONE "]) {
        assert.equal(consent.resolveCookieOptInRegions(bogus), "EEA_UK_CH");
        process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS = bogus;
        assert.equal(consent.resolveCookieOptInRegions(), "EEA_UK_CH");
        assert.equal(consent.resolveConsentMode("DE"), "opt_in");
        assert.equal(consent.resolveConsentMode(undefined), "opt_in");
      }

      // Default unset env in middleware: EEA, unknown, and CloudFront all resolve to opt_out.
      delete process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS;
      const deReq = new NextRequest("https://keploy.io/blog", {
        headers: { "x-vercel-ip-country": "DE" },
      });
      const deRes = await middleware(deReq);
      assert.equal(deRes.cookies.get(consent.CONSENT_MODE_COOKIE)?.value, "opt_out");
      assert.equal(
        deRes.headers.get("cache-control"),
        "private, no-store, no-cache, must-revalidate"
      );
    } finally {
      if (prev === undefined) delete process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS;
      else process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS = prev;
    }
  });

  it("RF-1 & I1: drops cf-ipcountry, enforces single writer when upstream header is present, and sets no-store whenever cookies are set", async () => {
    assert.equal(
      consent.readTrustedPlatformGeoCountry(makeHeaders({ "cf-ipcountry": "US" })),
      null,
      "spoofable cf-ipcountry must be ignored"
    );

    const upstreamReq = new NextRequest("https://keploy.io/blog", {
      headers: {
        "x-vercel-ip-country": "US",
        [consent.UPSTREAM_CONSENT_MODE_HEADER]: "opt_in",
      },
    });
    const upstreamRes = await middleware(upstreamReq);
    assert.equal(
      upstreamRes.cookies.get(consent.CONSENT_MODE_COOKIE),
      undefined,
      "blog middleware must skip keploy_consent_mode when upstream header is present"
    );

    const freshReq = new NextRequest("https://keploy.io/blog", {
      headers: { "x-vercel-ip-country": "US" },
    });
    const freshRes = await middleware(freshReq);
    assert.equal(freshRes.cookies.get(consent.CONSENT_MODE_COOKIE)?.value, "opt_out");
    assert.equal(
      freshRes.headers.get("cache-control"),
      "private, no-store, no-cache, must-revalidate"
    );
  });

  it("RF-2: never TTL-expires localStorage cookieConsent refusals (>365d stays OFF) and fails closed on legacy custom", () => {
    const nowMs = Date.parse("2028-01-01T00:00:00.000Z");
    const fourHundredDaysAgo = new Date(nowMs - 400 * 24 * 60 * 60 * 1000).toISOString();

    const oldRefusalRaw = JSON.stringify({
      version: 1,
      necessary: true,
      analytics: false,
      marketing: false,
      functional: false,
      updatedAt: fourHundredDaysAgo,
    });
    const parsedRefusal = consent.parseStoredConsent(oldRefusalRaw, nowMs);
    assert.notEqual(parsedRefusal, null, "400d-old refusal must NOT expire");
    assert.equal(parsedRefusal?.marketing, false);
    assert.equal(parsedRefusal?.analytics, false);

    const partialOldRefusal = consent.parseStoredConsent(
      JSON.stringify({
        version: 1,
        necessary: true,
        analytics: true,
        marketing: false,
        functional: true,
        updatedAt: fourHundredDaysAgo,
      }),
      nowMs
    );
    assert.notEqual(partialOldRefusal, null, "400d-old partial refusal must NOT expire");
    assert.equal(partialOldRefusal?.marketing, false);

    // Legacy "custom" string must fail closed even in opt_out mode and show banner until user acts.
    withMockBrowser({ localStorage: { [consent.CONSENT_STORAGE_KEY]: "custom" } }, () => {
      assert.equal(
        consent.isCategoryAllowed("analytics", { mode: "opt_out" }),
        false,
        'legacy "custom" must deny analytics in opt_out mode'
      );
      assert.equal(
        consent.isCategoryAllowed("marketing", { mode: "opt_out" }),
        false,
        'legacy "custom" must deny marketing in opt_out mode'
      );
      assert.equal(
        consent.isCategoryAllowed("functional", { mode: "opt_out" }),
        false,
        'legacy "custom" must deny functional in opt_out mode'
      );
      assert.equal(typeof consent.shouldShowCookieBanner, "function");
      assert.equal(consent.shouldShowCookieBanner({ mode: "opt_out" }), true);
    });
  });

  it("S4/T6/T7: canonical marketingOptOutSignal() enforces gpc > dnss, ignores all DNT variants, and fails closed on throwing GPC getters", () => {
    assert.equal(typeof consent.marketingOptOutSignal, "function", "marketingOptOutSignal must exist");
    assert.equal(typeof consent.isAdsAllowed, "function", "isAdsAllowed must exist");
    assert.equal("DNT_COOKIE" in consent, false, "DNT_COOKIE must be removed");
    assert.equal("isDoNotTrackEnabled" in consent, false, "isDoNotTrackEnabled must be removed");

    // Precedence: gpc > dnss > null; all DNT variants are ignored.
    assert.equal(
      consent.marketingOptOutSignal({
        navigator: { globalPrivacyControl: true, doNotTrack: "1" } as Record<string, unknown>,
        cookieHeader: "keploy_do_not_sell_share=1",
      }),
      "gpc"
    );
    assert.equal(
      consent.marketingOptOutSignal({
        navigator: { globalPrivacyControl: false, doNotTrack: "1" } as Record<string, unknown>,
        cookieHeader: "keploy_do_not_sell_share=1",
      }),
      "dnss"
    );
    assert.equal(
      consent.marketingOptOutSignal({
        navigator: { globalPrivacyControl: false, doNotTrack: "1" } as Record<string, unknown>,
        cookieHeader: "",
      }),
      null
    );
    assert.equal(
      consent.marketingOptOutSignal({
        navigator: { globalPrivacyControl: false, doNotTrack: "yes" } as Record<string, unknown>,
        cookieHeader: "",
      }),
      null
    );
    assert.equal(
      consent.marketingOptOutSignal({
        navigator: { globalPrivacyControl: false, msDoNotTrack: "1" } as Record<string, unknown>,
        cookieHeader: "",
      }),
      null
    );
    assert.equal(
      consent.marketingOptOutSignal({
        navigator: {},
        cookieHeader: "keploy_dnt=1",
      }),
      null
    );
    assert.equal(
      consent.marketingOptOutSignal({
        navigator: {},
        cookieHeader: "keploy_sec_gpc=1; keploy_dnt=1",
      }),
      "gpc"
    );
    assert.equal(
      consent.marketingOptOutSignal({
        navigator: {},
        cookieHeader: "keploy_consent_choice=v1:a1m0f1",
      }),
      "dnss"
    );
    assert.equal(
      consent.marketingOptOutSignal({
        navigator: { globalPrivacyControl: "1", doNotTrack: "0" } as Record<string, unknown>,
        cookieHeader: "",
      }),
      null
    );

    // Throwing GPC getter fails closed to "gpc".
    const throwingGpcNav = {};
    Object.defineProperty(throwingGpcNav, "globalPrivacyControl", {
      get() {
        throw new Error("blocked");
      },
    });
    assert.equal(
      consent.marketingOptOutSignal({ navigator: throwingGpcNav, cookieHeader: "" }),
      "gpc"
    );

    // Throwing DNT getters are never read and must not block marketing.
    const throwingDntNav = {};
    Object.defineProperty(throwingDntNav, "doNotTrack", {
      get() {
        throw new Error("blocked");
      },
    });
    assert.equal(
      consent.marketingOptOutSignal({ navigator: throwingDntNav, cookieHeader: "" }),
      null
    );

    const throwingWin = {};
    Object.defineProperty(throwingWin, "doNotTrack", {
      get() {
        throw new Error("blocked");
      },
    });
    withMockBrowser({ windowProps: throwingWin, cookie: "keploy_consent_mode=opt_out" }, () => {
      assert.equal(consent.marketingOptOutSignal(), null);
      assert.equal(consent.isCategoryAllowed("marketing", { mode: "opt_out" }), true);
      assert.equal(consent.isAdsAllowed({ mode: "opt_out" }), true);
    });

    // DNT does NOT block marketing or analytics in opt_out mode (identical to no signal).
    withMockBrowser(
      {
        navigator: { doNotTrack: "1", msDoNotTrack: "1" },
        windowProps: { doNotTrack: "1" },
        cookie: "keploy_consent_mode=opt_out; keploy_dnt=1",
      },
      () => {
        assert.equal(consent.marketingOptOutSignal(), null);
        assert.equal(consent.isCategoryAllowed("marketing", { mode: "opt_out" }), true);
        assert.equal(consent.isAdsAllowed({ mode: "opt_out" }), true);
        assert.equal(consent.isCategoryAllowed("analytics", { mode: "opt_out" }), true);
      }
    );

    // GPC STILL blocks marketing while allowing analytics in opt_out mode.
    withMockBrowser({ navigator: { globalPrivacyControl: true }, cookie: "keploy_consent_mode=opt_out" }, () => {
      assert.equal(consent.marketingOptOutSignal(), "gpc");
      assert.equal(consent.isCategoryAllowed("marketing", { mode: "opt_out" }), false);
      assert.equal(consent.isAdsAllowed({ mode: "opt_out" }), false);
      assert.equal(consent.isCategoryAllowed("analytics", { mode: "opt_out" }), true);
    });
    withMockBrowser({ navigator: {}, cookie: "keploy_consent_mode=opt_out; keploy_sec_gpc=1" }, () => {
      assert.equal(consent.marketingOptOutSignal(), "gpc");
      assert.equal(consent.isCategoryAllowed("marketing", { mode: "opt_out" }), false);
      assert.equal(consent.isAdsAllowed({ mode: "opt_out" }), false);
      assert.equal(consent.isCategoryAllowed("analytics", { mode: "opt_out" }), true);
    });
  });

  it("S7/T8: parses duplicate keploy_consent_choice (refusal wins), beats older local true, scans duplicates before host-only clear, and preserves a0 on DNSS", async () => {
    assert.equal(typeof consent.parseConsentChoiceCookies, "function");
    assert.equal(typeof consent.applyDoNotSellOrShare, "function");

    // Refusal 0 wins across duplicate cookies in BOTH orders ("1" before "0" AND "0" before "1").
    const mergedOneBeforeZero = consent.parseConsentChoiceCookies(
      "keploy_consent_choice=v1:a1m1f1; keploy_consent_choice=v1:a0m1f1"
    );
    assert.deepEqual(mergedOneBeforeZero, { analytics: false, marketing: true, functional: true });
    const mergedZeroBeforeOne = consent.parseConsentChoiceCookies(
      "keploy_consent_choice=v1:a0m1f1; keploy_consent_choice=v1:a1m1f1"
    );
    assert.deepEqual(mergedZeroBeforeOne, { analytics: false, marketing: true, functional: true });
    assert.deepEqual(
      consent.parseConsentChoiceCookies(
        "keploy_consent_choice=v1:a1m0f1; keploy_consent_choice=v1:a1m1f1"
      ),
      { analytics: true, marketing: false, functional: true }
    );
    assert.deepEqual(
      consent.parseConsentChoiceCookies(
        "keploy_consent_choice=v1:a1m1f0; keploy_consent_choice=v1:a1m1f1"
      ),
      { analytics: true, marketing: true, functional: false }
    );

    // Cookie a0 beats older localStorage cookieConsent true!
    const localAllTrue = JSON.stringify({
      version: 1,
      necessary: true,
      analytics: true,
      marketing: true,
      functional: true,
      updatedAt: new Date().toISOString(),
    });
    withMockBrowser(
      {
        cookie: "keploy_consent_mode=opt_out; keploy_consent_choice=v1:a0m1f1",
        localStorage: { [consent.CONSENT_STORAGE_KEY]: localAllTrue },
      },
      () => {
        assert.equal(consent.isCategoryAllowed("analytics", { mode: "opt_out" }), false);
        assert.equal(consent.isCategoryAllowed("marketing", { mode: "opt_out" }), true);
      }
    );

    // DNSS with duplicate cookies (.keploy.io v1:a1m1f1 + host-only v1:a0m1f1):
    // 1. Scans duplicates BEFORE clearing host-only.
    // 2. Clears host-only cookies (NO Domain, Max-Age=0).
    // 3. POSTs { analytics: false, marketing: false } to /consent-choice (never fabricates functional: true!).
    // 4. Fallback writes v1:a0m0f1 + keploy_do_not_sell_share=1 when POST returns 404.
    const postCalls: Array<{ url: string; init: RequestInit | undefined; cookiesAtFetch: string[] }> = [];
    await withMockBrowser(
      {
        cookie: "keploy_consent_mode=opt_out; keploy_consent_choice=v1:a1m1f1; keploy_consent_choice=v1:a0m1f1; _fbp=fb.1.1; _fbc=fb.1.2; _gcl_aw=123; _gcl_custom=456; _ga=GA1.1.1",
        hostname: "keploy.io",
        protocol: "https:",
      },
      async ({ cookieWrites, storage }) => {
        const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
          postCalls.push({
            url: String(url),
            init,
            cookiesAtFetch: [...cookieWrites],
          });
          return new Response("not found", { status: 404 });
        }) as unknown as typeof fetch;

        const result = await consent.applyDoNotSellOrShare({ fetchImpl: fakeFetch });
        assert.equal(result.wasMarketingAllowed, true);
        assert.deepEqual(result.choice, { analytics: false, marketing: false, functional: true });

        assert.equal(postCalls.length, 1);
        assert.equal(postCalls[0].url, "/consent-choice");
        assert.equal(postCalls[0].init?.method, "POST");
        assert.deepEqual(JSON.parse(String(postCalls[0].init?.body)), {
          analytics: false,
          marketing: false,
        });

        // Host-only clears ran unconditionally on keploy.io before writing .keploy.io fallback
        // (and NOT before fetch settles, preventing any mid-flight refusal window).
        assert.deepEqual(
          postCalls[0].cookiesAtFetch,
          [],
          "must not wipe cookies while POST /consent-choice is still in flight"
        );
        const hostOnlyChoiceClearIdx = cookieWrites.findIndex(
          (c) => c.startsWith("keploy_consent_choice=;") && c.includes("Max-Age=0") && !c.includes("Domain=")
        );
        const hostOnlyDnssClearIdx = cookieWrites.findIndex(
          (c) => c.startsWith("keploy_do_not_sell_share=;") && c.includes("Max-Age=0") && !c.includes("Domain=")
        );
        const sharedChoiceWriteIdx = cookieWrites.findIndex(
          (c) => c.includes("keploy_consent_choice=v1:a0m0f1") && c.includes("Domain=.keploy.io")
        );
        assert.ok(hostOnlyChoiceClearIdx >= 0, "expected host-only keploy_consent_choice clear");
        assert.ok(hostOnlyDnssClearIdx >= 0, "expected host-only keploy_do_not_sell_share clear");
        assert.ok(sharedChoiceWriteIdx > hostOnlyChoiceClearIdx, "host-only clear must precede fallback write");
        assert.ok(sharedChoiceWriteIdx > hostOnlyDnssClearIdx, "host-only DNSS clear must precede fallback write");
        assert.ok(
          cookieWrites.some(
            (c) => c.includes("keploy_do_not_sell_share=1") && c.includes("Domain=.keploy.io")
          )
        );

        // Marketing cookies expired on host-only + .keploy.io, while _ga was left untouched.
        for (const name of ["_fbp", "_fbc", "_gcl_aw", "_gcl_custom"]) {
          assert.ok(
            cookieWrites.some((c) => c.startsWith(`${name}=;`) && c.includes("Max-Age=0") && !c.includes("Domain=")),
            `expected host-only clear for ${name}`
          );
          assert.ok(
            cookieWrites.some((c) => c.startsWith(`${name}=;`) && c.includes("Max-Age=0") && c.includes("Domain=.keploy.io")),
            `expected .keploy.io clear for ${name}`
          );
        }
        assert.equal(
          cookieWrites.some((c) => c.startsWith("_ga=;")),
          false,
          "DNSS must leave _ga untouched"
        );
        // Never fabricated localStorage["cookieConsent"] when none existed.
        assert.equal(storage.getItem(consent.CONSENT_STORAGE_KEY), null);
      }
    );
  });

  it("T5: single-shot on-mount mirror fires POST /consent-choice once for unmirrored local refusal and skips when cookie already matches", async () => {
    assert.equal(typeof consent.mirrorLocalRefusalsToCookieOnce, "function");
    consent.resetConsentMirrorGuardForTests();

    const localRefusal = JSON.stringify({
      version: 1,
      necessary: true,
      analytics: false,
      marketing: true,
      functional: true,
      updatedAt: new Date().toISOString(),
    });

    // Case 1: cookie already matches -> 0 POSTs.
    let calls = 0;
    const fakeFetch = (async () => {
      calls += 1;
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;

    const skipped = await consent.mirrorLocalRefusalsToCookieOnce({
      storage: makeStorage({ [consent.CONSENT_STORAGE_KEY]: localRefusal }),
      cookieHeader: "keploy_consent_choice=v1:a0m1f1",
      fetchImpl: fakeFetch,
    });
    assert.equal(skipped, false);
    assert.equal(calls, 0);

    // Case 2: cookie missing -> fires ONCE with ONLY refusal bits (never fabricates marketing: true).
    const bodies: unknown[] = [];
    const trackingFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      calls += 1;
      bodies.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ forward: "none" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const first = await consent.mirrorLocalRefusalsToCookieOnce({
      storage: makeStorage({ [consent.CONSENT_STORAGE_KEY]: localRefusal }),
      cookieHeader: "",
      fetchImpl: trackingFetch,
    });
    const second = await consent.mirrorLocalRefusalsToCookieOnce({
      storage: makeStorage({ [consent.CONSENT_STORAGE_KEY]: localRefusal }),
      cookieHeader: "",
      fetchImpl: trackingFetch,
    });
    assert.equal(first, true);
    assert.equal(second, false);
    assert.equal(calls, 1);
    assert.deepEqual(bodies, [{ analytics: false }]);
    consent.resetConsentMirrorGuardForTests();
  });

  it("F3: fails closed on forward: failed, invalid/non-JSON 200, or network error; writes fallback cookie + retries merged refusal until forward: ok or none", async () => {
    assert.equal(typeof consent.isConsentForwardPending, "function");
    consent.resetConsentMirrorGuardForTests();

    const postBodies: unknown[] = [];
    const responses: Array<() => Promise<Response>> = [
      // 1. Initial DNSS click sees 200 { forward: "failed" } -> sets pending flag AND writes fallback cookie.
      async () =>
        new Response(JSON.stringify({ forward: "failed" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      // 2. Next page load retries merged refusal -> sees 200 { forward: "ok" } -> clears flag.
      async () =>
        new Response(JSON.stringify({ forward: "ok" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    ];

    const fakeFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      postBodies.push(JSON.parse(String(init?.body)));
      const next = responses.shift();
      if (!next) throw new Error("unexpected extra POST /consent-choice");
      return next();
    }) as unknown as typeof fetch;

    await withMockBrowser(
      {
        cookie: "keploy_consent_mode=opt_out; keploy_consent_choice=v1:a0m1f1",
        hostname: "keploy.io",
        protocol: "https:",
      },
      async ({ cookieWrites, storage }) => {
        // Step 1: DNSS on device holding v1:a0m1f1 -> forward: "failed" persists pending flag
        // AND writes .keploy.io JS fallback cookies (single fail-closed path).
        await consent.applyDoNotSellOrShare({
          storage,
          cookieHeader: "keploy_consent_mode=opt_out; keploy_consent_choice=v1:a0m1f1",
          fetchImpl: fakeFetch,
        });
        assert.equal(storage.getItem("keploy_consent_forward_pending_v1"), "1");
        assert.deepEqual(postBodies, [{ analytics: false, marketing: false }]);
        assert.ok(
          cookieWrites.some(
            (c) => c.includes("keploy_consent_choice=v1:a0m0f1") && c.includes("Domain=.keploy.io")
          ),
          "200 { forward: 'failed' } must write .keploy.io JS fallback cookie"
        );
        assert.ok(
          cookieWrites.some(
            (c) => c.includes("keploy_do_not_sell_share=1") && c.includes("Domain=.keploy.io")
          ),
          "200 { forward: 'failed' } must write .keploy.io DNSS fallback cookie"
        );

        // Step 2: Next load re-POSTs ONLY the merged 0 bits (never functional: true) -> forward: "ok" clears flag.
        consent.resetConsentMirrorGuardForTests();
        const retried = await consent.mirrorLocalRefusalsToCookieOnce({
          storage,
          cookieHeader: "keploy_consent_mode=opt_out; keploy_consent_choice=v1:a0m0f1; keploy_do_not_sell_share=1",
          fetchImpl: fakeFetch,
        });
        assert.equal(retried, true);
        assert.equal(storage.getItem("keploy_consent_forward_pending_v1"), null);
        assert.deepEqual(postBodies, [
          { analytics: false, marketing: false },
          { analytics: false, marketing: false },
        ]);

        // Step 3: Subsequent load does NOT re-POST once flag is cleared.
        consent.resetConsentMirrorGuardForTests();
        const thirdLoad = await consent.mirrorLocalRefusalsToCookieOnce({
          storage,
          cookieHeader: "keploy_consent_mode=opt_out; keploy_consent_choice=v1:a0m0f1; keploy_do_not_sell_share=1",
          fetchImpl: fakeFetch,
        });
        assert.equal(thirdLoad, false);
        assert.equal(postBodies.length, 2);
      }
    );

    // Step 4: Every non-confirmed outcome (200 { forward: "failed" }, 200 {}, non-JSON 200,
    // 200 { forward: "bogus" }, 200 null, AND network throw) takes the exact same fail-closed path:
    // keeps pending flag = "1" AND writes .keploy.io JS fallback cookies on both initial POST and retry!
    const failClosedCases: Array<{
      label: string;
      fetchImpl: typeof fetch;
    }> = [
      {
        label: '200 { forward: "failed" }',
        fetchImpl: (async () =>
          new Response(JSON.stringify({ forward: "failed" }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          })) as unknown as typeof fetch,
      },
      {
        label: "200 {} missing forward",
        fetchImpl: (async () =>
          new Response(JSON.stringify({}), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          })) as unknown as typeof fetch,
      },
      {
        label: "non-JSON 200",
        fetchImpl: (async () =>
          new Response("<html>ok</html>", {
            status: 200,
            headers: { "Content-Type": "text/html" },
          })) as unknown as typeof fetch,
      },
      {
        label: '200 { forward: "bogus" }',
        fetchImpl: (async () =>
          new Response(JSON.stringify({ forward: "bogus" }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          })) as unknown as typeof fetch,
      },
      {
        label: "200 null",
        fetchImpl: (async () =>
          new Response("null", {
            status: 200,
            headers: { "Content-Type": "application/json" },
          })) as unknown as typeof fetch,
      },
      {
        label: "network error throw",
        fetchImpl: (async () => {
          throw new Error("offline");
        }) as unknown as typeof fetch,
      },
    ];

    for (const testCase of failClosedCases) {
      await withMockBrowser(
        {
          cookie: "keploy_consent_mode=opt_out",
          hostname: "keploy.io",
          protocol: "https:",
        },
        async ({ cookieWrites, storage: browserStorage }) => {
          await consent.applyDoNotSellOrShare({
            storage: browserStorage,
            cookieHeader: "keploy_consent_mode=opt_out",
            fetchImpl: testCase.fetchImpl,
          });
          assert.equal(
            browserStorage.getItem("keploy_consent_forward_pending_v1"),
            "1",
            `${testCase.label} must persist keploy_consent_forward_pending_v1="1"`
          );
          assert.ok(
            cookieWrites.some(
              (c) => c.includes("keploy_consent_choice=v1:a-m0f-") && c.includes("Domain=.keploy.io")
            ),
            `${testCase.label} must write .keploy.io keploy_consent_choice fallback cookie`
          );
          assert.ok(
            cookieWrites.some(
              (c) => c.includes("keploy_do_not_sell_share=1") && c.includes("Domain=.keploy.io")
            ),
            `${testCase.label} must write .keploy.io keploy_do_not_sell_share fallback cookie`
          );

          // Retry via mirrorLocalRefusalsToCookieOnce with the same failing response must keep
          // pending flag = "1" AND re-write the .keploy.io fallback cookies (kills RETRY_CLEARS_pending).
          consent.resetConsentMirrorGuardForTests();
          cookieWrites.length = 0;
          const retriedFail = await consent.mirrorLocalRefusalsToCookieOnce({
            storage: browserStorage,
            cookieHeader:
              "keploy_consent_mode=opt_out; keploy_consent_choice=v1:a-m0f-; keploy_do_not_sell_share=1",
            fetchImpl: testCase.fetchImpl,
          });
          assert.equal(retriedFail, true, `${testCase.label} retry must attempt POST`);
          assert.equal(
            browserStorage.getItem("keploy_consent_forward_pending_v1"),
            "1",
            `${testCase.label} retry must keep keploy_consent_forward_pending_v1="1"`
          );
          assert.ok(
            cookieWrites.some(
              (c) => c.includes("keploy_consent_choice=v1:a-m0f-") && c.includes("Domain=.keploy.io")
            ),
            `${testCase.label} retry must write .keploy.io keploy_consent_choice fallback cookie`
          );
          assert.ok(
            cookieWrites.some(
              (c) => c.includes("keploy_do_not_sell_share=1") && c.includes("Domain=.keploy.io")
            ),
            `${testCase.label} retry must write .keploy.io keploy_do_not_sell_share fallback cookie`
          );

          // Subsequent load receiving 200 { forward: "none" } clears pending flag and stops retrying.
          consent.resetConsentMirrorGuardForTests();
          let validCalls = 0;
          const validFetch = (async () => {
            validCalls += 1;
            return new Response(JSON.stringify({ forward: "none" }), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            });
          }) as unknown as typeof fetch;

          const retriedValid = await consent.mirrorLocalRefusalsToCookieOnce({
            storage: browserStorage,
            cookieHeader:
              "keploy_consent_mode=opt_out; keploy_consent_choice=v1:a-m0f-; keploy_do_not_sell_share=1",
            fetchImpl: validFetch,
          });
          assert.equal(retriedValid, true);
          assert.equal(validCalls, 1);
          assert.equal(browserStorage.getItem("keploy_consent_forward_pending_v1"), null);

          consent.resetConsentMirrorGuardForTests();
          const afterValid = await consent.mirrorLocalRefusalsToCookieOnce({
            storage: browserStorage,
            cookieHeader:
              "keploy_consent_mode=opt_out; keploy_consent_choice=v1:a-m0f-; keploy_do_not_sell_share=1",
            fetchImpl: validFetch,
          });
          assert.equal(afterValid, false);
          assert.equal(validCalls, 1);
        }
      );
    }
    consent.resetConsentMirrorGuardForTests();
  });

  it("T9: banner OK writes ONLY cookie_notice_dismissed_v1 and never writes cookieConsent or keploy_consent_choice", () => {
    assert.equal(typeof consent.dismissCookieNotice, "function");
    assert.equal(typeof consent.shouldShowCookieBanner, "function");

    withMockBrowser({ cookie: "keploy_consent_mode=opt_out" }, ({ cookieWrites, storage }) => {
      assert.equal(consent.shouldShowCookieBanner({ mode: "opt_out" }), true);
      consent.dismissCookieNotice();
      assert.equal(storage.getItem("cookie_notice_dismissed_v1"), "1");
      assert.equal(storage.getItem(consent.CONSENT_STORAGE_KEY), null);
      assert.deepEqual(cookieWrites, []);
      assert.equal(consent.shouldShowCookieBanner({ mode: "opt_out" }), false);
      // opt_in mode ignores cookie_notice_dismissed_v1.
      assert.equal(consent.shouldShowCookieBanner({ mode: "opt_in" }), true);
    });
  });

  it("I2 & §5.3: lib/blog-mql.ts sends explicit JSON marketingConsent/consentSource/gpc (omitting dnt) and NEVER sets credentials: include", () => {
    const prevTelemetryUrl = process.env.NEXT_PUBLIC_TELEMETRY_URL;
    process.env.NEXT_PUBLIC_TELEMETRY_URL = "https://telemetry.keploy.io";
    try {
      const captured: Array<{ url: string; init: RequestInit | undefined }> = [];
      const mockFetch = ((url: string | URL | Request, init?: RequestInit) => {
        captured.push({ url: String(url), init });
        return Promise.resolve(new Response('{"ok":true}', { status: 200 }));
      }) as unknown as typeof fetch;

      const sampleLead = {
        email: "dev@keploy.io",
        name: "Dev",
        source: "blog-newsletter",
        page: "https://keploy.io/blog/test",
        recaptchaToken: "tok",
      };

      // 1. Default-on after banner OK dismissal -> marketingConsent: true, consentSource: "default".
      withMockBrowser(
        {
          cookie: "keploy_consent_mode=opt_out",
          localStorage: { cookie_notice_dismissed_v1: "1" },
          navigator: {},
          windowProps: {},
          fetchImpl: mockFetch,
        },
        () => {
          sendBlogLead(sampleLead);
        }
      );

      // 2. Explicit opt-out via keploy_consent_choice=v1:a-m0f- -> marketingConsent: false, consentSource: "choice".
      withMockBrowser(
        {
          cookie: "keploy_consent_mode=opt_out; keploy_consent_choice=v1:a-m0f-; keploy_do_not_sell_share=1",
          navigator: {},
          windowProps: {},
          fetchImpl: mockFetch,
        },
        () => {
          sendBlogLead(sampleLead);
        }
      );

      // 3. GPC active -> marketingConsent: false, gpc: true, no dnt field.
      withMockBrowser(
        {
          cookie: "keploy_consent_mode=opt_out",
          navigator: { globalPrivacyControl: true },
          windowProps: {},
          fetchImpl: mockFetch,
        },
        () => {
          sendBlogLead(sampleLead);
        }
      );

      // 4. DNT active -> ignored (identical to no header): marketingConsent: true, gpc: false, no dnt field.
      withMockBrowser(
        {
          cookie: "keploy_consent_mode=opt_out; keploy_dnt=1",
          navigator: { doNotTrack: "1" },
          windowProps: { doNotTrack: "1" },
          fetchImpl: mockFetch,
        },
        () => {
          sendBlogLead(sampleLead);
        }
      );

      // 5. Region switch for absent mode cookie:
      // unset, "", and "NONE" default to global default-on (marketingConsent: true, consentSource: "default");
      // explicit "EEA_UK_CH" and invalid non-empty "INVALID" fail closed (marketingConsent: false).
      const prevRegions = process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS;
      try {
        for (const val of [undefined, "", "NONE", "INVALID", "EEA_UK_CH"]) {
          if (val === undefined) delete process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS;
          else process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS = val;
          withMockBrowser(
            {
              cookie: "",
              navigator: {},
              windowProps: {},
              fetchImpl: mockFetch,
            },
            () => {
              sendBlogLead(sampleLead);
            }
          );
        }
      } finally {
        if (prevRegions === undefined) delete process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS;
        else process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS = prevRegions;
      }

      assert.equal(captured.length, 9);
      for (const call of captured) {
        assert.equal(call.url, "https://telemetry.keploy.io/blog-mql");
        assert.notEqual(
          call.init?.credentials,
          "include",
          "blog-mql fetch MUST NEVER send credentials: include"
        );
        const parsed = JSON.parse(String(call.init?.body));
        assert.equal(
          typeof parsed.marketingConsent,
          "boolean",
          "marketingConsent must serialize as a real JSON boolean"
        );
        assert.equal(
          typeof parsed.gpc,
          "boolean",
          "gpc must serialize as a real JSON boolean"
        );
        assert.equal(
          "dnt" in parsed,
          false,
          "dnt must not be emitted in /blog-mql payload"
        );
        assert.equal(
          typeof parsed.consentSource,
          "string",
          "consentSource must serialize as a JSON string"
        );
      }

      const body1 = JSON.parse(String(captured[0].init?.body));
      assert.equal(body1.marketingConsent, true);
      assert.equal(body1.consentSource, "default");
      assert.equal(body1.gpc, false);

      const body2 = JSON.parse(String(captured[1].init?.body));
      assert.equal(body2.marketingConsent, false);
      assert.equal(body2.consentSource, "choice");
      assert.equal(body2.gpc, false);

      const body3 = JSON.parse(String(captured[2].init?.body));
      assert.equal(body3.marketingConsent, false);
      assert.equal(body3.consentSource, "default");
      assert.equal(body3.gpc, true);

      const body4 = JSON.parse(String(captured[3].init?.body));
      assert.equal(body4.marketingConsent, true);
      assert.equal(body4.consentSource, "default");
      assert.equal(body4.gpc, false);

      // Indices 4..6: unset, "", "NONE" -> global default-on (marketingConsent: true, consentSource: "default").
      for (const idx of [4, 5, 6]) {
        const b = JSON.parse(String(captured[idx].init?.body));
        assert.equal(b.marketingConsent, true);
        assert.equal(b.consentSource, "default");
        assert.equal(b.gpc, false);
      }
      // Indices 7..8: "INVALID", "EEA_UK_CH" -> fail closed (marketingConsent: false).
      for (const idx of [7, 8]) {
        const b = JSON.parse(String(captured[idx].init?.body));
        assert.equal(b.marketingConsent, false);
        assert.equal(b.consentSource, "default");
        assert.equal(b.gpc, false);
      }
    } finally {
      if (prevTelemetryUrl === undefined) delete process.env.NEXT_PUBLIC_TELEMETRY_URL;
      else process.env.NEXT_PUBLIC_TELEMETRY_URL = prevTelemetryUrl;
    }
  });

  it("Footer renders BOTH Cookie settings and Do Not Sell or Share My Personal Information, and next.config.js validates NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS", () => {
    const footerPath = path.resolve(process.cwd(), "components/footer.tsx");
    const footerSrc = fs.readFileSync(footerPath, "utf8");
    assert.ok(footerSrc.includes('data-testid="footer-cookie-settings"'));
    assert.ok(footerSrc.includes('data-testid="footer-do-not-sell-share"'));
    assert.ok(footerSrc.includes("Do Not Sell or Share My Personal Information"));

    const configPath = path.resolve(process.cwd(), "next.config.js");
    const prevWp = process.env.WORDPRESS_API_URL;
    const prevRegions = process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS;
    process.env.WORDPRESS_API_URL = "https://wp.keploy.io/graphql";
    try {
      for (const invalidVal of ["INVALID", "BOGUS_VALUE"]) {
        process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS = invalidVal;
        delete require.cache[require.resolve(configPath)];
        assert.throws(() => require(configPath), /NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS/);
      }
      for (const validVal of [undefined, "", "NONE", "EEA_UK_CH"]) {
        if (validVal === undefined) delete process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS;
        else process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS = validVal;
        delete require.cache[require.resolve(configPath)];
        assert.doesNotThrow(() => require(configPath));
      }
    } finally {
      delete require.cache[require.resolve(configPath)];
      if (prevWp === undefined) delete process.env.WORDPRESS_API_URL;
      else process.env.WORDPRESS_API_URL = prevWp;
      if (prevRegions === undefined) delete process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS;
      else process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS = prevRegions;
    }
  });

  it("CookieBanner public modal copy omits internal tracking/measurement IDs, drops DNT, gates EEA copy behind EEA_UK_CH, and KeployUICapture uses pre-import GPC gate with honorPrivacySignals: false", () => {
    const bannerPath = path.resolve(process.cwd(), "components/CookieBanner.tsx");
    const bannerSrc = fs.readFileSync(bannerPath, "utf8");
    for (const forbidden of [
      "G-TLL6DW2H6N",
      "G-GYS09X6KHS",
      "iu0391ggta",
      "jymj0ktwcp",
      "3176938",
      "6644a0d6a54b5b0438c841cc",
      "cookieConsent",
      "cookie_notice_dismissed_v1",
      "keploy_consent_forward_pending_v1",
      "keploy_consent_mode",
      "Do Not Track",
      "isDoNotTrackEnabled",
    ]) {
      assert.equal(
        bannerSrc.includes(forbidden),
        false,
        `CookieBanner.tsx must not expose internal tracking ID, storage key, or DNT mention: ${forbidden}`
      );
    }
    assert.ok(
      bannerSrc.includes('optInRegions === "EEA_UK_CH"'),
      "CookieBanner.tsx must gate EEA/UK/CH opt-in copy behind optInRegions === 'EEA_UK_CH'"
    );
    assert.ok(
      bannerSrc.includes(
        "Consent mode (session cookie) — records the consent defaults for your visit"
      ),
      "CookieBanner.tsx must use neutral consent defaults wording under default NONE"
    );
    assert.ok(
      bannerSrc.includes(
        "Consent mode (session cookie) — records whether opt-in or opt-out defaults apply to your visit"
      ),
      "CookieBanner.tsx must keep neutral EEA/UK/CH consent mode wording behind EEA_UK_CH"
    );

    const capturePath = path.resolve(process.cwd(), "components/KeployUICapture.tsx");
    const captureSrc = fs.readFileSync(capturePath, "utf8");
    assert.ok(
      /^\s*honorPrivacySignals:\s*false,/m.test(captureSrc),
      "KeployUICapture.tsx must pass honorPrivacySignals: false so SDK does not block on DNT"
    );
    assert.ok(
      captureSrc.includes("isGlobalPrivacyControlEnabled()"),
      "KeployUICapture.tsx must check isGlobalPrivacyControlEnabled() pre-import"
    );
    assert.equal(
      /doNotTrack|Do Not Track|\bDNT\b/i.test(captureSrc),
      false,
      "KeployUICapture.tsx must not reference DNT"
    );
  });

  it("mergeConsentChoicePatch: non-live true NEVER turns a 0 refusal bit back into 1", () => {
    const existing = { analytics: false, marketing: false, functional: null };
    const nonLiveDefault = consent.mergeConsentChoicePatch(existing, {
      analytics: true,
      marketing: true,
      functional: true,
    });
    assert.deepEqual(
      nonLiveDefault,
      { analytics: false, marketing: false, functional: true },
      "non-live true (omitted allowGrantOverride) must never flip a 0 refusal to 1"
    );

    const nonLiveExplicitFalse = consent.mergeConsentChoicePatch(
      existing,
      { analytics: true, marketing: true, functional: true },
      { allowGrantOverride: false }
    );
    assert.deepEqual(
      nonLiveExplicitFalse,
      { analytics: false, marketing: false, functional: true },
      "non-live true (allowGrantOverride: false) must never flip a 0 refusal to 1"
    );

    const liveGrant = consent.mergeConsentChoicePatch(
      existing,
      { analytics: true, marketing: true, functional: true },
      { allowGrantOverride: true }
    );
    assert.deepEqual(
      liveGrant,
      { analytics: true, marketing: true, functional: true },
      "explicit live grant (allowGrantOverride: true) may turn 0 into 1"
    );
  });

  it("global default-on (NONE) resolves all regions and CloudFront to opt_out, skips secret check on hot path, enforces strict literal cookies, and keeps dormant EEA_UK_CH hook fail-closed", async () => {
    const prevSecret = process.env.CLOUDFRONT_ORIGIN_SECRET;
    const prevRegions = process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS;
    process.env.CLOUDFRONT_ORIGIN_SECRET = "prod-cf-secret";
    delete process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS;
    try {
      // 1. Default (unset -> NONE): EEA (DE/FR/GB/CH), unknown, and CloudFront (x-amz-cf-id / Via)
      // first-hit visitors ALL resolve to opt_out with no-store Cache-Control.
      for (const tc of [
        { label: "DE", headers: { "x-vercel-ip-country": "DE" } },
        { label: "FR", headers: { "x-vercel-ip-country": "FR" } },
        { label: "GB", headers: { "x-vercel-ip-country": "GB" } },
        { label: "CH", headers: { "x-vercel-ip-country": "CH" } },
        { label: "unknown", headers: {} },
        { label: "CloudFront x-amz-cf-id + DE", headers: { "x-amz-cf-id": "cf-default-de", "x-vercel-ip-country": "DE" } },
        {
          label: "CloudFront Via + GB",
          headers: { via: "2.0 d111111abcdef8.cloudfront.net (CloudFront)", "x-vercel-ip-country": "GB" },
        },
      ]) {
        assert.equal(
          consent.resolveConsentModeFromHeaders(new Headers(tc.headers), { trustedCloudFront: false }),
          "opt_out",
          `default NONE must resolve ${tc.label} to opt_out`
        );
        const res = await middleware({
          method: "GET",
          url: "https://keploy.io/blog",
          nextUrl: { pathname: "/blog", protocol: "https:" },
          headers: new Headers(tc.headers),
        } as never);
        assert.equal(
          res.cookies.get(consent.CONSENT_MODE_COOKIE)?.value,
          "opt_out",
          `default NONE middleware must set opt_out for ${tc.label}`
        );
        assert.equal(
          res.headers.get("cache-control"),
          "private, no-store, no-cache, must-revalidate",
          `default NONE middleware must emit no-store on Set-Cookie for ${tc.label}`
        );
      }

      // 2. Under default NONE, middleware skips hashing CLOUDFRONT_ORIGIN_SECRET on the hot path
      // even when a matching X-Keploy-Origin-Secret header is sent; EEA_UK_CH control verifies SHA-256 IS called.
      let digestCalls = 0;
      const origDigest = globalThis.crypto.subtle.digest.bind(globalThis.crypto.subtle);
      const origSubtle = globalThis.crypto.subtle;
      Object.defineProperty(globalThis.crypto, "subtle", {
        configurable: true,
        value: {
          digest: (...args: Parameters<typeof origDigest>) => {
            digestCalls += 1;
            return origDigest(...args);
          },
        },
      });
      try {
        const hotPathRes = await middleware({
          method: "GET",
          url: "https://keploy.io/blog",
          nextUrl: { pathname: "/blog", protocol: "https:" },
          headers: new Headers({
            "x-keploy-origin-secret": "prod-cf-secret",
            "x-amz-cf-id": "cf-hot-path",
            "cloudfront-viewer-country": "DE",
          }),
        } as never);
        assert.equal(hotPathRes.cookies.get(consent.CONSENT_MODE_COOKIE)?.value, "opt_out");
        assert.equal(digestCalls, 0, "default NONE hot path must skip origin-secret SHA-256 verification");

        // EEA_UK_CH control: matching X-Keploy-Origin-Secret MUST invoke SHA-256 verification.
        process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS = "EEA_UK_CH";
        const eeaControlRes = await middleware({
          method: "GET",
          url: "https://keploy.io/blog",
          nextUrl: { pathname: "/blog", protocol: "https:" },
          headers: new Headers({
            "x-keploy-origin-secret": "prod-cf-secret",
            "x-amz-cf-id": "cf-eea-control",
            "cloudfront-viewer-country": "DE",
            "x-vercel-ip-country": "US",
          }),
        } as never);
        assert.equal(eeaControlRes.cookies.get(consent.CONSENT_MODE_COOKIE)?.value, "opt_in");
        assert.ok(digestCalls > 0, "EEA_UK_CH control must invoke SHA-256 verification for matching secret");
      } finally {
        delete process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS;
        Object.defineProperty(globalThis.crypto, "subtle", {
          configurable: true,
          value: origSubtle,
        });
      }

      // 3. Under default NONE, strict literal cookie check overwrites quoted, percent-encoded,
      // space-padded, duplicate (identical or conflicting), stale opt_in, and invalid cookies cleanly.
      for (const badCookie of [
        `${consent.CONSENT_MODE_COOKIE}="opt_out"`,
        `${consent.CONSENT_MODE_COOKIE}=%6Fpt_out`,
        `${consent.CONSENT_MODE_COOKIE}= opt_out `,
        `${consent.CONSENT_MODE_COOKIE}=opt_out; ${consent.CONSENT_MODE_COOKIE}=opt_out`,
        `${consent.CONSENT_MODE_COOKIE}=opt_in; ${consent.CONSENT_MODE_COOKIE}=opt_out`,
        `${consent.CONSENT_MODE_COOKIE}=opt_out; ${consent.CONSENT_MODE_COOKIE}=opt_in`,
        `${consent.CONSENT_MODE_COOKIE}=opt_in`,
        `${consent.CONSENT_MODE_COOKIE}=invalid`,
      ]) {
        const res = await middleware({
          method: "GET",
          url: "https://keploy.io/blog",
          nextUrl: { pathname: "/blog", protocol: "https:" },
          headers: new Headers({
            "x-amz-cf-id": "cf-default-bad-cookie",
            "x-vercel-ip-country": "DE",
            cookie: badCookie,
          }),
        } as never);
        assert.equal(
          res.cookies.get(consent.CONSENT_MODE_COOKIE)?.value,
          "opt_out",
          `bad/stale cookie (${badCookie}) must be overwritten cleanly to opt_out under default NONE`
        );
        assert.equal(
          res.headers.get("cache-control"),
          "private, no-store, no-cache, must-revalidate",
          `overwrite for (${badCookie}) must set no-store Cache-Control`
        );
      }

      // parseConsentModeCookie strictly rejects quoted, percent-encoded, padded, and conflicting cookies.
      assert.equal(consent.parseConsentModeCookie(`${consent.CONSENT_MODE_COOKIE}="opt_out"`), "opt_in");
      assert.equal(consent.parseConsentModeCookie(`${consent.CONSENT_MODE_COOKIE}=%6Fpt_out`), "opt_in");
      assert.equal(consent.parseConsentModeCookie(`${consent.CONSENT_MODE_COOKIE}= opt_out `), "opt_in");
      assert.equal(
        consent.getClientConsentMode({ cookieHeader: `${consent.CONSENT_MODE_COOKIE}="opt_out"` }),
        "opt_in"
      );

      // 4. Sec-GPC emits private, no-store even when cookies already match;
      // DNT: 1 is ignored completely (never sets keploy_dnt, never forces no-store).
      const gpcMatchedRes = await middleware({
        method: "GET",
        url: "https://keploy.io/blog/community/post",
        nextUrl: { pathname: "/blog/community/post", protocol: "https:" },
        headers: new Headers({
          "x-amz-cf-id": "cf-gpc-matched",
          "sec-gpc": "1",
          cookie: `${consent.CONSENT_MODE_COOKIE}=opt_out; ${consent.SEC_GPC_COOKIE}=1`,
        }),
      } as never);
      assert.equal(gpcMatchedRes.cookies.getAll().length, 0);
      assert.equal(
        gpcMatchedRes.headers.get("cache-control"),
        "private, no-store, no-cache, must-revalidate",
        "Sec-GPC: 1 must always emit no-store Cache-Control"
      );

      const dntMatchedRes = await middleware({
        method: "GET",
        url: "https://keploy.io/blog/community/post",
        nextUrl: { pathname: "/blog/community/post", protocol: "https:" },
        headers: new Headers({
          "x-amz-cf-id": "cf-dnt-matched",
          dnt: "1",
          cookie: `${consent.CONSENT_MODE_COOKIE}=opt_out`,
        }),
      } as never);
      assert.equal(dntMatchedRes.cookies.getAll().length, 0);
      assert.equal(dntMatchedRes.cookies.get("keploy_dnt"), undefined);
      assert.equal(
        dntMatchedRes.headers.get("cache-control"),
        null,
        "DNT: 1 must be treated identically to no header (no forced no-store)"
      );

      const dntFreshRes = await middleware({
        method: "GET",
        url: "https://keploy.io/blog/community/post",
        nextUrl: { pathname: "/blog/community/post", protocol: "https:" },
        headers: new Headers({
          "x-amz-cf-id": "cf-dnt-fresh",
          dnt: "1",
        }),
      } as never);
      assert.equal(dntFreshRes.cookies.get(consent.CONSENT_MODE_COOKIE)?.value, "opt_out");
      assert.equal(
        dntFreshRes.cookies.get("keploy_dnt"),
        undefined,
        "DNT: 1 must never set keploy_dnt cookie"
      );

      // 5. Explicit dormant "EEA_UK_CH" hook: fail-closed geo checks without Decision-(b) preservation.
      process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS = "EEA_UK_CH";

      // CloudFront-without-secret (x-amz-cf-id or Via) ignores x-vercel-ip-country and forged CloudFront-Viewer-Country.
      const cfNoSecret = new Headers({
        "x-amz-cf-id": "cf-blog-req-123",
        "x-vercel-ip-country": "US",
        "cloudfront-viewer-country": "US",
      });
      assert.equal(consent.readTrustedPlatformGeoCountry(cfNoSecret, { trustedCloudFront: false }), null);
      assert.equal(consent.resolveConsentModeFromHeaders(cfNoSecret, { trustedCloudFront: false }), "opt_in");

      const viaCf = new Headers({
        via: "2.0 d111111abcdef8.cloudfront.net (CloudFront)",
        "x-vercel-ip-country": "US",
      });
      assert.equal(consent.readTrustedPlatformGeoCountry(viaCf, { trustedCloudFront: false }), null);
      assert.equal(consent.resolveConsentModeFromHeaders(viaCf, { trustedCloudFront: false }), "opt_in");

      // Forged CloudFront-Viewer-Country: US without secret fails closed to opt_in in middleware.
      const forgedCfRes = await middleware({
        method: "GET",
        url: "https://keploy.io/blog",
        nextUrl: { pathname: "/blog", protocol: "https:" },
        headers: new Headers({
          "x-amz-cf-id": "cf-forged-us",
          "cloudfront-viewer-country": "US",
          "x-vercel-ip-country": "US",
        }),
      } as never);
      assert.equal(
        forgedCfRes.cookies.get(consent.CONSENT_MODE_COOKIE)?.value,
        "opt_in",
        "forged CloudFront-Viewer-Country: US without secret must fail closed to opt_in under EEA_UK_CH"
      );

      // Even with a stale opt_out cookie, CloudFront-without-secret under EEA_UK_CH overwrites to opt_in (no preservation workaround).
      const staleCfRes = await middleware({
        method: "GET",
        url: "https://keploy.io/blog/community/post",
        nextUrl: { pathname: "/blog/community/post", protocol: "https:" },
        headers: new Headers({
          "x-amz-cf-id": "cf-blog-returning",
          "x-vercel-ip-country": "US",
          cookie: `${consent.CONSENT_MODE_COOKIE}=opt_out`,
        }),
      } as never);
      assert.equal(
        staleCfRes.cookies.get(consent.CONSENT_MODE_COOKIE)?.value,
        "opt_in",
        "CloudFront without secret under EEA_UK_CH must fail closed and overwrite stale opt_out to opt_in"
      );

      // Trusted CloudFront (valid secret): US -> opt_out, DE -> opt_in, missing country -> opt_in (no fallback to x-vercel-ip-country).
      const trustedUsRes = await middleware({
        method: "GET",
        url: "https://keploy.io/blog",
        nextUrl: { pathname: "/blog", protocol: "https:" },
        headers: new Headers({
          "x-keploy-origin-secret": "prod-cf-secret",
          "cloudfront-viewer-country": "US",
          "x-amz-cf-id": "cf-trusted-us",
          "x-vercel-ip-country": "DE",
        }),
      } as never);
      assert.equal(trustedUsRes.cookies.get(consent.CONSENT_MODE_COOKIE)?.value, "opt_out");

      const trustedDeRes = await middleware({
        method: "GET",
        url: "https://keploy.io/blog",
        nextUrl: { pathname: "/blog", protocol: "https:" },
        headers: new Headers({
          "x-keploy-origin-secret": "prod-cf-secret",
          "cloudfront-viewer-country": "DE",
          "x-amz-cf-id": "cf-trusted-de",
          "x-vercel-ip-country": "US",
          cookie: `${consent.CONSENT_MODE_COOKIE}=opt_out`,
        }),
      } as never);
      assert.equal(trustedDeRes.cookies.get(consent.CONSENT_MODE_COOKIE)?.value, "opt_in");

      const trustedMissingRes = await middleware({
        method: "GET",
        url: "https://keploy.io/blog",
        nextUrl: { pathname: "/blog", protocol: "https:" },
        headers: new Headers({
          "x-keploy-origin-secret": "prod-cf-secret",
          "x-amz-cf-id": "cf-trusted-missing",
          "x-vercel-ip-country": "US",
          cookie: `${consent.CONSENT_MODE_COOKIE}=opt_out`,
        }),
      } as never);
      assert.equal(trustedMissingRes.cookies.get(consent.CONSENT_MODE_COOKIE)?.value, "opt_in");

      // Direct non-CloudFront hits under EEA_UK_CH: DE -> opt_in, US -> opt_out, unknown -> opt_in.
      const directDeRes = await middleware({
        method: "GET",
        url: "https://keploy.io/blog",
        nextUrl: { pathname: "/blog", protocol: "https:" },
        headers: new Headers({
          "x-vercel-ip-country": "DE",
          cookie: `${consent.CONSENT_MODE_COOKIE}=opt_out`,
        }),
      } as never);
      assert.equal(directDeRes.cookies.get(consent.CONSENT_MODE_COOKIE)?.value, "opt_in");

      const directUsRes = await middleware({
        method: "GET",
        url: "https://keploy.io/blog",
        nextUrl: { pathname: "/blog", protocol: "https:" },
        headers: new Headers({
          "x-vercel-ip-country": "US",
          cookie: `${consent.CONSENT_MODE_COOKIE}=opt_in`,
        }),
      } as never);
      assert.equal(directUsRes.cookies.get(consent.CONSENT_MODE_COOKIE)?.value, "opt_out");

      const directUnknownRes = await middleware({
        method: "GET",
        url: "https://keploy.io/blog",
        nextUrl: { pathname: "/blog", protocol: "https:" },
        headers: new Headers({}),
      } as never);
      assert.equal(directUnknownRes.cookies.get(consent.CONSENT_MODE_COOKIE)?.value, "opt_in");
    } finally {
      if (prevSecret === undefined) delete process.env.CLOUDFRONT_ORIGIN_SECRET;
      else process.env.CLOUDFRONT_ORIGIN_SECRET = prevSecret;
      if (prevRegions === undefined) delete process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS;
      else process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS = prevRegions;
    }
  });
});
