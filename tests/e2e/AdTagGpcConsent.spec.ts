import { test, expect, devices, type Browser, type Page } from "@playwright/test";

const AD_AND_MARKETING_PATTERNS: ReadonlyArray<{ name: string; pattern: RegExp }> = [
  { name: "linkedin-script", pattern: /licdn\.com/i },
  { name: "linkedin-pixel", pattern: /linkedin\.com/i },
  { name: "apollo-script", pattern: /apollo\.io/i },
  { name: "apollo-events", pattern: /aplo-evnt\.com/i },
  { name: "meta-pixel", pattern: /facebook\.(com|net)|fbevents\.js/i },
  { name: "google-ads", pattern: /doubleclick\.net|googlesyndication\.com|googleadservices\.com/i },
];

const GA_LOADER_RE = /googletagmanager\.com\/gtag\/js\?id=G-GYS09X6KHS/i;
const CLARITY_RE = /clarity\.ms\/tag\/jymj0ktwcp/i;
const SWG_RE = /news\.google\.com\/swg/i;

const ALLOWED_STATIC_HOSTS = new Set([
  "keploy-devrel.s3.us-west-2.amazonaws.com",
  "wp.keploy.io",
  "secure.gravatar.com",
  "pbs.twimg.com",
  "keploy.io",
  "api.github.com",
  "marketplace.visualstudio.com",
]);

interface RecordedRequests {
  adRequests: Array<{ name: string; url: string }>;
  gaRequests: string[];
  clarityRequests: string[];
  swgRequests: string[];
}

async function attachNetworkRecorder(page: Page, baseURL: string): Promise<RecordedRequests> {
  const recorded: RecordedRequests = {
    adRequests: [],
    gaRequests: [],
    clarityRequests: [],
    swgRequests: [],
  };
  const ownOrigin = new URL(baseURL).origin;
  const graphqlOrigin = new URL(
    process.env.PLAYWRIGHT_GRAPHQL_URL || "http://localhost:4000/graphql"
  ).origin;

  await page.route("**/*", async (route) => {
    const url = route.request().url();
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      await route.abort();
      return;
    }

    if (parsed.protocol === "data:" || parsed.protocol === "blob:") {
      await route.continue();
      return;
    }
    if (parsed.origin === ownOrigin) {
      await route.continue();
      return;
    }

    for (const rule of AD_AND_MARKETING_PATTERNS) {
      if (rule.pattern.test(url)) {
        recorded.adRequests.push({ name: rule.name, url });
        await route.fulfill({ status: 204, body: "" });
        return;
      }
    }

    if (GA_LOADER_RE.test(url)) {
      recorded.gaRequests.push(url);
      await route.fulfill({
        status: 200,
        contentType: "application/javascript",
        body: "/* stubbed gtag.js */",
      });
      return;
    }

    if (CLARITY_RE.test(url)) {
      recorded.clarityRequests.push(url);
      await route.fulfill({
        status: 200,
        contentType: "application/javascript",
        body: "/* stubbed clarity */",
      });
      return;
    }

    if (SWG_RE.test(url)) {
      recorded.swgRequests.push(url);
      await route.fulfill({
        status: 200,
        contentType: "application/javascript",
        body: "/* stubbed swg */",
      });
      return;
    }

    if (parsed.origin === graphqlOrigin && parsed.pathname.startsWith("/graphql")) {
      await route.continue();
      return;
    }

    if (ALLOWED_STATIC_HOSTS.has(parsed.hostname.toLowerCase())) {
      await route.fulfill({ status: 200, contentType: "image/svg+xml", body: "" });
      return;
    }

    await route.abort();
  });

  return recorded;
}

function makeStoredConsentJson(choices: {
  analytics: boolean;
  marketing: boolean;
  functional: boolean;
}): string {
  return JSON.stringify({
    version: 1,
    necessary: true,
    analytics: choices.analytics,
    marketing: choices.marketing,
    functional: choices.functional,
    updatedAt: new Date().toISOString(),
  });
}

async function readNormalizedDataLayer(page: Page): Promise<unknown[][]> {
  return page.evaluate(() => {
    const dl = (window as unknown as { dataLayer?: unknown[] }).dataLayer || [];
    return dl.map((entry) => {
      if (entry && typeof entry === "object" && "length" in (entry as Record<string, unknown>)) {
        return Array.from(entry as ArrayLike<unknown>);
      }
      return [entry];
    });
  });
}

function assertGtagPrivacyRows(
  rows: unknown[][],
  expectedAdsAllowed: boolean
): void {
  const expectedAdsState = expectedAdsAllowed ? "granted" : "denied";

  const consentDefaultIdx = rows.findIndex(
    (r) => r[0] === "consent" && r[1] === "default"
  );
  const rdpSetIdx = rows.findIndex(
    (r) => r[0] === "set" && r[1] === "restricted_data_processing" && r[2] === true
  );
  const configIdx = rows.findIndex(
    (r) => r[0] === "config" && r[1] === "G-GYS09X6KHS"
  );

  expect(consentDefaultIdx, "gtag consent default must be pushed").toBeGreaterThanOrEqual(0);
  expect(rdpSetIdx, "gtag set restricted_data_processing true must be pushed").toBeGreaterThanOrEqual(0);
  expect(configIdx, "gtag config G-GYS09X6KHS must be pushed").toBeGreaterThanOrEqual(0);
  expect(consentDefaultIdx, "consent default must precede config").toBeLessThan(configIdx);
  expect(rdpSetIdx, "set restricted_data_processing must precede config").toBeLessThan(configIdx);

  const defaultPayload = rows[consentDefaultIdx][2] as Record<string, unknown>;
  expect(defaultPayload.ad_storage).toBe(expectedAdsState);
  expect(defaultPayload.ad_user_data).toBe(expectedAdsState);
  expect(defaultPayload.ad_personalization).toBe(expectedAdsState);
  expect(defaultPayload.analytics_storage).toBe("granted");

  const configPayload = rows[configIdx][2] as Record<string, unknown>;
  expect(configPayload.restricted_data_processing).toBe(true);
  expect(configPayload.allow_ad_personalization_signals).toBe(false);
  expect(configPayload.allow_google_signals).toBe(expectedAdsAllowed);

  // When ads are expected to be denied, no later consent update may grant them
  if (!expectedAdsAllowed) {
    const grantedUpdate = rows.find((r) => {
      if (r[0] !== "consent" || r[1] !== "update") return false;
      const p = r[2] as Record<string, unknown> | undefined;
      return (
        p?.ad_storage === "granted" ||
        p?.ad_user_data === "granted" ||
        p?.ad_personalization === "granted"
      );
    });
    expect(
      grantedUpdate,
      "No consent update may grant ad_storage/ad_user_data/ad_personalization when opted out or under GPC"
    ).toBeUndefined();
  }
}

test.describe("blog-website ad/marketing tag GPC and consent gating", () => {
  test("SSR HTML never emits unconditional LinkedIn noscript pixel or ad/analytics tags", async ({
    request,
    baseURL,
  }) => {
    for (const country of ["US", "DE"]) {
      const res = await request.get(`${baseURL!}`, {
        headers: { "x-vercel-ip-country": country },
      });
      expect(res.status()).toBe(200);
      const html = await res.text();
      expect(html, `SSR HTML (${country}) must not contain LinkedIn noscript pixel`).not.toContain(
        "px.ads.linkedin.com"
      );
      expect(html, `SSR HTML (${country}) must not contain LinkedIn script`).not.toContain(
        "snap.licdn.com"
      );
      expect(html, `SSR HTML (${country}) must not contain Apollo script`).not.toContain(
        "assets.apollo.io"
      );
      expect(html, `SSR HTML (${country}) must not contain GA loader`).not.toContain(
        "googletagmanager.com/gtag/js"
      );
    }
  });

  test("US + GPC (no stored consent): zero LinkedIn/Apollo/ad requests, GA4 ads denied with RDP", async ({
    browser,
    baseURL,
  }) => {
    const context = await (browser as Browser).newContext({
      ...devices["Desktop Chrome"],
      baseURL,
      extraHTTPHeaders: {
        "x-vercel-ip-country": "US",
        "Sec-GPC": "1",
      },
    });
    await context.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, "globalPrivacyControl", {
        get: () => true,
        configurable: true,
      });
    });

    try {
      const page = await context.newPage();
      const recorded = await attachNetworkRecorder(page, baseURL!);

      await page.goto("", { waitUntil: "load" });
      await page.waitForTimeout(1500);

      expect(await page.evaluate(() => document.cookie)).toContain("keploy_consent_mode=opt_out");
      expect(recorded.adRequests, "US + GPC must fire zero ad/marketing requests").toEqual([]);

      const domState = await page.evaluate(() => ({
        linkedinBase: document.getElementById("linkedin-insight-base") !== null,
        apolloScript: document.getElementById("apollo-tracker") !== null,
        linkedinExternal: document.querySelectorAll('script[src*="licdn.com"]').length,
        apolloExternal: document.querySelectorAll('script[src*="apollo.io"]').length,
        noscriptLinkedin: document.body.innerHTML.includes("px.ads.linkedin.com"),
        lintrkType: typeof (window as unknown as { lintrk?: unknown }).lintrk,
        partnerIds: (window as unknown as { _linkedin_data_partner_ids?: unknown })
          ._linkedin_data_partner_ids,
      }));
      expect(domState.linkedinBase).toBe(false);
      expect(domState.apolloScript).toBe(false);
      expect(domState.linkedinExternal).toBe(0);
      expect(domState.apolloExternal).toBe(0);
      expect(domState.noscriptLinkedin).toBe(false);
      expect(domState.lintrkType).toBe("undefined");
      expect(domState.partnerIds).toBeUndefined();

      await expect.poll(() => recorded.gaRequests.length).toBeGreaterThan(0);
      const rows = await readNormalizedDataLayer(page);
      assertGtagPrivacyRows(rows, false);

      // Client-side SPA navigation keeps LinkedIn/Apollo off
      const techLink = page.locator('a[href*="/technology"]').first();
      await expect(techLink).toBeVisible();
      await techLink.click();
      await expect(page).toHaveURL(/\/blog\/technology/);
      await page.waitForTimeout(1000);
      expect(recorded.adRequests).toEqual([]);
      expect(
        await page.evaluate(() => typeof (window as unknown as { lintrk?: unknown }).lintrk)
      ).toBe("undefined");
    } finally {
      await context.close();
    }
  });

  test("US + GPC with stored marketing: true still blocks all LinkedIn/Apollo/ad tags", async ({
    browser,
    baseURL,
  }) => {
    const context = await (browser as Browser).newContext({
      ...devices["Desktop Chrome"],
      baseURL,
      extraHTTPHeaders: {
        "x-vercel-ip-country": "US",
        "Sec-GPC": "1",
      },
    });
    const storedJson = makeStoredConsentJson({
      analytics: true,
      marketing: true,
      functional: true,
    });
    await context.addInitScript((consentValue: string) => {
      Object.defineProperty(Navigator.prototype, "globalPrivacyControl", {
        get: () => true,
        configurable: true,
      });
      window.localStorage.setItem("cookieConsent", consentValue);
    }, storedJson);

    try {
      const page = await context.newPage();
      const recorded = await attachNetworkRecorder(page, baseURL!);

      await page.goto("", { waitUntil: "load" });
      await page.waitForTimeout(1500);

      expect(recorded.adRequests, "GPC must override stored marketing: true").toEqual([]);
      expect(
        await page.evaluate(() => ({
          linkedinBase: document.getElementById("linkedin-insight-base") !== null,
          apolloScript: document.getElementById("apollo-tracker") !== null,
          lintrkType: typeof (window as unknown as { lintrk?: unknown }).lintrk,
        }))
      ).toEqual({
        linkedinBase: false,
        apolloScript: false,
        lintrkType: "undefined",
      });

      await expect.poll(() => recorded.gaRequests.length).toBeGreaterThan(0);
      const rows = await readNormalizedDataLayer(page);
      assertGtagPrivacyRows(rows, false);
    } finally {
      await context.close();
    }
  });

  test("US + throwing navigator.globalPrivacyControl getter fails safe without breaking render", async ({
    browser,
    baseURL,
  }) => {
    const context = await (browser as Browser).newContext({
      ...devices["Desktop Chrome"],
      baseURL,
      extraHTTPHeaders: { "x-vercel-ip-country": "US" },
    });
    await context.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, "globalPrivacyControl", {
        get() {
          throw new Error("privacy extension threw on GPC read");
        },
        configurable: true,
      });
    });

    try {
      const page = await context.newPage();
      const pageErrors: string[] = [];
      page.on("pageerror", (err) => pageErrors.push(err.message));
      const recorded = await attachNetworkRecorder(page, baseURL!);

      await page.goto("", { waitUntil: "load" });
      await page.waitForTimeout(1500);

      expect(pageErrors, "Throwing GPC getter must not crash page render").toEqual([]);
      expect(recorded.adRequests, "Throwing GPC getter must fail closed and block ad tags").toEqual(
        []
      );

      await expect.poll(() => recorded.gaRequests.length).toBeGreaterThan(0);
      const rows = await readNormalizedDataLayer(page);
      assertGtagPrivacyRows(rows, false);
    } finally {
      await context.close();
    }
  });

  test("EEA (DE): blocks all ad/GA/Clarity/SWG tags with no consent, keeps ads off on analytics-only, loads LinkedIn + Apollo after marketing opt-in", async ({
    browser,
    baseURL,
  }) => {
    const context = await (browser as Browser).newContext({
      ...devices["Desktop Chrome"],
      baseURL,
      extraHTTPHeaders: { "x-vercel-ip-country": "DE" },
    });

    try {
      const page = await context.newPage();
      const recorded = await attachNetworkRecorder(page, baseURL!);

      // 1. No consent: zero ad, GA, Clarity, or SWG requests even after user interaction
      await page.goto("", { waitUntil: "load" });
      await page.mouse.wheel(0, 500);
      await page.keyboard.press("ArrowDown");
      await page.waitForTimeout(1500);
      expect(await page.evaluate(() => document.cookie)).toContain("keploy_consent_mode=opt_in");
      expect(recorded.adRequests).toEqual([]);
      expect(recorded.gaRequests).toEqual([]);
      expect(recorded.clarityRequests, "EEA without analytics consent must not load Clarity").toEqual([]);
      expect(recorded.swgRequests, "EEA without functional consent must not load SWG").toEqual([]);

      // 2. Grant analytics-only consent: GA loads with ads denied + RDP, LinkedIn/Apollo stay blocked
      const analyticsOnly = makeStoredConsentJson({
        analytics: true,
        marketing: false,
        functional: false,
      });
      await page.evaluate((consentValue: string) => {
        window.localStorage.setItem("cookieConsent", consentValue);
        window.dispatchEvent(new CustomEvent("keploy:cookie-consent-changed"));
      }, analyticsOnly);

      await expect.poll(() => recorded.gaRequests.length).toBeGreaterThan(0);
      await page.waitForTimeout(1000);
      expect(recorded.adRequests, "Analytics-only must not load LinkedIn or Apollo").toEqual([]);
      const analyticsOnlyRows = await readNormalizedDataLayer(page);
      assertGtagPrivacyRows(analyticsOnlyRows, false);

      // 3. Opt into Marketing (without GPC): LinkedIn and Apollo load, GA4 updates ad consent once without duplicate config
      const withMarketing = makeStoredConsentJson({
        analytics: true,
        marketing: true,
        functional: false,
      });
      await page.evaluate((consentValue: string) => {
        window.localStorage.setItem("cookieConsent", consentValue);
        window.dispatchEvent(new CustomEvent("keploy:cookie-consent-changed"));
      }, withMarketing);

      await expect
        .poll(() => recorded.adRequests.some((r) => r.name === "linkedin-script"), {
          timeout: 10000,
        })
        .toBe(true);
      await expect
        .poll(() => recorded.adRequests.some((r) => r.name === "apollo-script"), {
          timeout: 10000,
        })
        .toBe(true);

      const updatedRows = await readNormalizedDataLayer(page);
      const updateIdx = updatedRows.findIndex(
        (r) => r[0] === "consent" && r[1] === "update"
      );
      expect(updateIdx, "GA4 must emit consent update when marketing is granted").toBeGreaterThan(-1);
      const updatePayload = updatedRows[updateIdx][2] as Record<string, unknown>;
      expect(updatePayload.ad_storage).toBe("granted");
      expect(updatePayload.ad_user_data).toBe("granted");
      expect(updatePayload.ad_personalization).toBe("granted");
      expect(
        updatedRows.filter((r) => r[0] === "config").length,
        "Mid-session marketing opt-in must not emit duplicate gtag config / page_view"
      ).toBe(1);
    } finally {
      await context.close();
    }
  });

  test("EU outermost region (RE) and unknown geo fail closed to opt_in with zero ad requests", async ({
    browser,
    baseURL,
  }) => {
    for (const headers of [{ "x-vercel-ip-country": "RE" }, {} as Record<string, string>]) {
      const context = await (browser as Browser).newContext({
        ...devices["Desktop Chrome"],
        baseURL,
        extraHTTPHeaders: headers,
      });
      try {
        const page = await context.newPage();
        const recorded = await attachNetworkRecorder(page, baseURL!);

        await page.goto("", { waitUntil: "load" });
        await page.waitForTimeout(1200);

        expect(await page.evaluate(() => document.cookie)).toContain("keploy_consent_mode=opt_in");
        expect(recorded.adRequests).toEqual([]);
        expect(recorded.gaRequests).toEqual([]);
        expect(recorded.swgRequests).toEqual([]);
      } finally {
        await context.close();
      }
    }
  });

  test("US (no GPC, no refusal): LinkedIn and Apollo load normally, GA4 applies universal RDP and npa, and SPA nav emits zero spurious consent updates", async ({
    browser,
    baseURL,
  }) => {
    const context = await (browser as Browser).newContext({
      ...devices["Desktop Chrome"],
      baseURL,
      extraHTTPHeaders: { "x-vercel-ip-country": "US" },
    });

    try {
      const page = await context.newPage();
      const recorded = await attachNetworkRecorder(page, baseURL!);

      await page.goto("", { waitUntil: "load" });
      expect(await page.evaluate(() => document.cookie)).toContain("keploy_consent_mode=opt_out");

      await expect
        .poll(() => recorded.adRequests.some((r) => r.name === "linkedin-script"), {
          timeout: 10000,
        })
        .toBe(true);
      await expect
        .poll(() => recorded.adRequests.some((r) => r.name === "apollo-script"), {
          timeout: 10000,
        })
        .toBe(true);
      await expect.poll(() => recorded.gaRequests.length).toBeGreaterThan(0);

      const rowsBeforeNav = await readNormalizedDataLayer(page);
      assertGtagPrivacyRows(rowsBeforeNav, true);

      // SPA navigation must not flap consent to denied and back
      const techLink = page.locator('a[href*="/technology"]').first();
      await expect(techLink).toBeVisible();
      await techLink.click();
      await expect(page).toHaveURL(/\/blog\/technology/);
      await page.waitForTimeout(1000);

      const rowsAfterNav = await readNormalizedDataLayer(page);
      const spuriousDeniedUpdates = rowsAfterNav.filter((r) => {
        if (r[0] !== "consent" || r[1] !== "update") return false;
        const payload = r[2] as Record<string, unknown> | undefined;
        return (
          payload?.ad_storage === "denied" ||
          payload?.analytics_storage === "denied"
        );
      });
      expect(
        spuriousDeniedUpdates,
        "SPA navigation must not emit spurious denied consent updates"
      ).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test("US (no GPC) with explicit marketing opt-out blocks LinkedIn/Apollo and denies GA4 ads", async ({
    browser,
    baseURL,
  }) => {
    const context = await (browser as Browser).newContext({
      ...devices["Desktop Chrome"],
      baseURL,
      extraHTTPHeaders: { "x-vercel-ip-country": "US" },
    });
    const optedOut = makeStoredConsentJson({
      analytics: true,
      marketing: false,
      functional: true,
    });
    await context.addInitScript((consentValue: string) => {
      window.localStorage.setItem("cookieConsent", consentValue);
    }, optedOut);

    try {
      const page = await context.newPage();
      const recorded = await attachNetworkRecorder(page, baseURL!);

      await page.goto("", { waitUntil: "load" });
      await page.waitForTimeout(1500);

      expect(recorded.adRequests).toEqual([]);
      await expect.poll(() => recorded.gaRequests.length).toBeGreaterThan(0);
      const rows = await readNormalizedDataLayer(page);
      assertGtagPrivacyRows(rows, false);
    } finally {
      await context.close();
    }
  });

  test("middleware preserves upstream x-keploy-upstream-consent-mode: opt_in over x-vercel-ip-country: US", async ({
    browser,
    baseURL,
  }) => {
    const context = await (browser as Browser).newContext({
      ...devices["Desktop Chrome"],
      baseURL,
      extraHTTPHeaders: {
        "x-vercel-ip-country": "US",
        "x-keploy-upstream-consent-mode": "opt_in",
      },
    });

    try {
      const page = await context.newPage();
      const recorded = await attachNetworkRecorder(page, baseURL!);

      await page.goto("", { waitUntil: "load" });
      await page.mouse.wheel(0, 500);
      await page.waitForTimeout(1500);

      expect(await page.evaluate(() => document.cookie)).toContain("keploy_consent_mode=opt_in");
      expect(recorded.adRequests).toEqual([]);
      expect(recorded.gaRequests).toEqual([]);
      expect(recorded.clarityRequests).toEqual([]);
      expect(recorded.swgRequests).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test("middleware sets keploy_consent_mode only on GET document requests, never on HEAD, x-nextjs-data, or non-document fetches", async ({
    request,
    baseURL,
  }) => {
    const getSetCookies = (res: { headersArray(): Array<{ name: string; value: string }> }) =>
      res
        .headersArray()
        .filter((h) => h.name.toLowerCase() === "set-cookie")
        .map((h) => h.value);

    const docRes = await request.get(`${baseURL!}`, {
      headers: { "x-vercel-ip-country": "US", "sec-fetch-dest": "document" },
    });
    expect(docRes.status()).toBe(200);
    expect(
      getSetCookies(docRes).some((c) => c.includes("keploy_consent_mode=opt_out")),
      "GET document must set keploy_consent_mode=opt_out"
    ).toBe(true);

    const headRes = await request.head(`${baseURL!}`, {
      headers: { "x-vercel-ip-country": "US" },
    });
    expect(
      getSetCookies(headRes).some((c) => c.includes("keploy_consent_mode")),
      "HEAD request must not emit Set-Cookie: keploy_consent_mode"
    ).toBe(false);

    const nextDataRes = await request.get(`${baseURL!}`, {
      headers: { "x-vercel-ip-country": "US", "x-nextjs-data": "1" },
    });
    expect(
      getSetCookies(nextDataRes).some((c) => c.includes("keploy_consent_mode")),
      "x-nextjs-data request must not emit Set-Cookie: keploy_consent_mode"
    ).toBe(false);

    const fetchRes = await request.get(`${baseURL!}`, {
      headers: { "x-vercel-ip-country": "US", "sec-fetch-dest": "empty" },
    });
    expect(
      getSetCookies(fetchRes).some((c) => c.includes("keploy_consent_mode")),
      "sec-fetch-dest: empty request must not emit Set-Cookie: keploy_consent_mode"
    ).toBe(false);
  });

  test("DNSS modal focus trap, no fabricated analytics/functional consent, opt-out enforcement, and explicit Accept All opt-back-in", async ({
    browser,
    baseURL,
  }) => {
    const context = await (browser as Browser).newContext({
      ...devices["Desktop Chrome"],
      baseURL,
      extraHTTPHeaders: { "x-vercel-ip-country": "US" },
    });

    try {
      const page = await context.newPage();
      const recorded = await attachNetworkRecorder(page, baseURL!);

      await page.goto("", { waitUntil: "load" });
      await expect
        .poll(() => recorded.adRequests.some((r) => r.name === "linkedin-script"), {
          timeout: 10000,
        })
        .toBe(true);

      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      const dnssButton = page.getByTestId("do-not-sell-share-link");
      await expect(dnssButton).toBeVisible();
      await expect(dnssButton).toHaveText("Do Not Sell or Share My Personal Information");
      await expect(dnssButton).toHaveAttribute("aria-haspopup", "dialog");

      // Open dialog -> focus lands on the Close button (not the external CCPA link), Tab traps, Escape restores trigger focus
      await dnssButton.click();
      const dialog = page.getByTestId("do-not-sell-share-modal");
      await expect(dialog).toBeVisible();
      await expect(dialog.locator('a[href="https://keploy.io/legal/CCPA"]')).toBeVisible();

      const focusAfterOpen = await page.evaluate(() => ({
        testId: document.activeElement?.getAttribute("data-testid") || "",
        tagName: document.activeElement?.tagName || "",
        insideDialog: Boolean(
          document.querySelector('[data-testid="do-not-sell-share-modal"]')?.contains(document.activeElement)
        ),
      }));
      expect(focusAfterOpen.insideDialog, "Focus must move into dialog on open").toBe(true);
      expect(focusAfterOpen.tagName, "Initial focus must not land on an external link").not.toBe("A");
      expect(focusAfterOpen.testId, "Initial focus should land on the Close button").toBe(
        "do-not-sell-share-close"
      );

      // Cycle Tab 4 times (3 focusable elements inside dialog: CCPA link, Close, Confirm) — focus must stay trapped
      for (let i = 0; i < 4; i++) {
        await page.keyboard.press("Tab");
        const stillInside = await page.evaluate(() => {
          const d = document.querySelector('[data-testid="do-not-sell-share-modal"]');
          return Boolean(d && document.activeElement && d.contains(document.activeElement));
        });
        expect(stillInside, `Tab #${i + 1} must stay trapped inside DNSS dialog`).toBe(true);
      }

      // Shift+Tab must also stay trapped
      await page.keyboard.press("Shift+Tab");
      const stillInsideShift = await page.evaluate(() => {
        const d = document.querySelector('[data-testid="do-not-sell-share-modal"]');
        return Boolean(d && document.activeElement && d.contains(document.activeElement));
      });
      expect(stillInsideShift, "Shift+Tab must stay trapped inside DNSS dialog").toBe(true);

      // Escape closes dialog and returns focus to trigger button
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect
        .poll(() =>
          page.evaluate(() => document.activeElement?.getAttribute("data-testid") || "")
        )
        .toBe("do-not-sell-share-link");

      // Reopen and confirm opt-out (triggers reload because marketing was active)
      await dnssButton.click();
      await expect(dialog).toBeVisible();

      recorded.adRequests.length = 0;
      recorded.gaRequests.length = 0;
      await Promise.all([
        page.waitForNavigation({ waitUntil: "load" }),
        page.getByTestId("do-not-sell-share-confirm").click(),
      ]);
      await page.waitForTimeout(1500);

      expect(await page.evaluate(() => document.cookie)).toContain("keploy_do_not_sell_share=1");
      // Cookie banner must not re-prompt a US visitor after a Do Not Sell or Share opt-out
      await expect(page.getByTestId("cookie-banner")).toHaveCount(0);
      // No stored consent existed prior -> must not fabricate analytics:true or functional:true in localStorage
      const storedAfterUsDnss = await page.evaluate(() =>
        window.localStorage.getItem("cookieConsent")
      );
      expect(
        storedAfterUsDnss,
        "DNSS opt-out without prior stored consent must not fabricate cookieConsent in localStorage"
      ).toBeNull();
      expect(recorded.adRequests, "After DNSS opt-out, zero ad/marketing requests may fire").toEqual(
        []
      );

      await expect.poll(() => recorded.gaRequests.length).toBeGreaterThan(0);
      const rows = await readNormalizedDataLayer(page);
      assertGtagPrivacyRows(rows, false);

      // Navigating to another blog page also keeps the cookie banner suppressed
      const techLink = page.locator('a[href*="/technology"]').first();
      await expect(techLink).toBeVisible();
      await techLink.click();
      await expect(page).toHaveURL(/\/blog\/technology/);
      await page.waitForTimeout(800);
      await expect(page.getByTestId("cookie-banner")).toHaveCount(0);
      expect(recorded.adRequests).toEqual([]);

      // Closing Cookie settings via Close button or Escape while opted out (with no stored record) must not re-show the banner
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.getByTestId("footer-cookie-settings").click();
      const prefsDialogForDismiss = page.getByRole("dialog");
      await expect(prefsDialogForDismiss).toBeVisible();
      await prefsDialogForDismiss.getByRole("button", { name: "Close" }).click();
      await expect(prefsDialogForDismiss).toBeHidden();
      await expect(page.getByTestId("cookie-banner")).toHaveCount(0);

      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.getByTestId("footer-cookie-settings").click();
      await expect(prefsDialogForDismiss).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(prefsDialogForDismiss).toBeHidden();
      await expect(page.getByTestId("cookie-banner")).toHaveCount(0);

      // Cookie settings defaults Marketing OFF under DNSS; Save untouched and Reject All both keep the cookie
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.getByTestId("footer-cookie-settings").click();
      const prefsDialog = page.getByRole("dialog");
      await expect(prefsDialog.getByTestId("cookie-toggle-marketing")).toHaveAttribute(
        "aria-checked",
        "false"
      );
      await prefsDialog.getByRole("button", { name: "Save My Preferences" }).click();
      await page.waitForTimeout(800);
      expect(
        await page.evaluate(() => document.cookie),
        "Saving preferences with Marketing OFF must preserve keploy_do_not_sell_share=1"
      ).toContain("keploy_do_not_sell_share=1");
      expect(recorded.adRequests).toEqual([]);

      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.getByTestId("footer-cookie-settings").click();
      await Promise.all([
        page.waitForNavigation({ waitUntil: "load" }),
        page.getByRole("dialog").getByRole("button", { name: "Reject All" }).click(),
      ]);
      await page.waitForTimeout(800);
      expect(
        await page.evaluate(() => document.cookie),
        "Reject All must preserve keploy_do_not_sell_share=1"
      ).toContain("keploy_do_not_sell_share=1");
      expect(recorded.adRequests).toEqual([]);

      // Explicit Accept All (without GPC) inside the preferences modal clears keploy_do_not_sell_share and loads LinkedIn + Apollo
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.getByTestId("footer-cookie-settings").click();
      await page.getByRole("dialog").getByRole("button", { name: "Accept All" }).click();

      await expect
        .poll(() => page.evaluate(() => document.cookie.includes("keploy_do_not_sell_share=1")))
        .toBe(false);
      await expect
        .poll(() => recorded.adRequests.some((r) => r.name === "linkedin-script"), {
          timeout: 10000,
        })
        .toBe(true);
      await expect
        .poll(() => recorded.adRequests.some((r) => r.name === "apollo-script"), {
          timeout: 10000,
        })
        .toBe(true);
    } finally {
      await context.close();
    }
  });

  test("banner Accept All keeps keploy_do_not_sell_share=1 intact while preferences modal marketing toggle opt-in clears it", async ({
    browser,
    baseURL,
  }) => {
    const context = await (browser as Browser).newContext({
      ...devices["Desktop Chrome"],
      baseURL,
      extraHTTPHeaders: { "x-vercel-ip-country": "DE" },
    });
    const parsedBase = new URL(baseURL!);
    await context.addCookies([
      {
        name: "keploy_do_not_sell_share",
        value: "1",
        domain: parsedBase.hostname,
        path: "/",
      },
    ]);

    try {
      const page = await context.newPage();
      const recorded = await attachNetworkRecorder(page, baseURL!);

      await page.goto("", { waitUntil: "load" });
      const banner = page.getByTestId("cookie-banner");
      await expect(banner).toBeVisible();
      const dnssNote = banner.getByTestId("cookie-banner-dnss-note");
      await expect(dnssNote).toBeVisible();
      await expect(dnssNote).toContainText(
        "Your Do Not Sell or Share preference stays active; change it in Cookie settings."
      );

      // Clicking banner Accept All must treat DNSS like GPC: keep cookie, keep marketing false, zero ad requests
      await banner.getByRole("button", { name: "Accept All" }).click();
      await expect(banner).toBeHidden();
      await page.waitForTimeout(1500);

      expect(
        await page.evaluate(() => document.cookie),
        "Banner Accept All must not clear keploy_do_not_sell_share=1"
      ).toContain("keploy_do_not_sell_share=1");
      const savedAfterBanner = await page.evaluate(() =>
        JSON.parse(window.localStorage.getItem("cookieConsent") || "null")
      );
      expect(savedAfterBanner?.analytics).toBe(true);
      expect(savedAfterBanner?.functional).toBe(true);
      expect(savedAfterBanner?.marketing).toBe(false);
      expect(recorded.adRequests, "Banner Accept All under DNSS must fire zero ad requests").toEqual(
        []
      );
      await expect.poll(() => recorded.gaRequests.length).toBeGreaterThan(0);
      const rows = await readNormalizedDataLayer(page);
      assertGtagPrivacyRows(rows, false);

      // Opening Cookie settings modal and explicitly enabling Marketing clears DNSS (when GPC is off)
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.getByTestId("footer-cookie-settings").click();
      const prefsDialog = page.getByRole("dialog");
      const marketingToggle = prefsDialog.getByTestId("cookie-toggle-marketing");
      await expect(marketingToggle).toHaveAttribute("aria-checked", "false");
      await marketingToggle.click();
      await expect(marketingToggle).toHaveAttribute("aria-checked", "true");
      await prefsDialog.getByRole("button", { name: "Save My Preferences" }).click();

      await expect
        .poll(() => page.evaluate(() => document.cookie.includes("keploy_do_not_sell_share=1")))
        .toBe(false);
      await expect
        .poll(() => recorded.adRequests.some((r) => r.name === "linkedin-script"), {
          timeout: 10000,
        })
        .toBe(true);
      await expect
        .poll(() => recorded.adRequests.some((r) => r.name === "apollo-script"), {
          timeout: 10000,
        })
        .toBe(true);
    } finally {
      await context.close();
    }
  });

  test("US + GPC with keploy_do_not_sell_share=1 preserves opt-out cookie and blocks ad tags even after Accept All", async ({
    browser,
    baseURL,
  }) => {
    const context = await (browser as Browser).newContext({
      ...devices["Desktop Chrome"],
      baseURL,
      extraHTTPHeaders: {
        "x-vercel-ip-country": "US",
        "Sec-GPC": "1",
      },
    });
    const parsedBase = new URL(baseURL!);
    await context.addCookies([
      {
        name: "keploy_do_not_sell_share",
        value: "1",
        domain: parsedBase.hostname,
        path: "/",
      },
    ]);
    await context.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, "globalPrivacyControl", {
        get: () => true,
        configurable: true,
      });
    });

    try {
      const page = await context.newPage();
      const recorded = await attachNetworkRecorder(page, baseURL!);

      await page.goto("", { waitUntil: "load" });
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.getByTestId("footer-cookie-settings").click();
      await page.getByRole("dialog").getByRole("button", { name: "Accept All" }).click();
      await page.waitForTimeout(1500);

      expect(
        await page.evaluate(() => document.cookie),
        "Accept All under active GPC must keep keploy_do_not_sell_share=1 intact"
      ).toContain("keploy_do_not_sell_share=1");
      expect(recorded.adRequests, "Accept All under active GPC must fire zero ad requests").toEqual(
        []
      );
      await expect.poll(() => recorded.gaRequests.length).toBeGreaterThan(0);
      const rows = await readNormalizedDataLayer(page);
      assertGtagPrivacyRows(rows, false);
    } finally {
      await context.close();
    }
  });

  test("EEA visitor clicking footer DNSS sets opt-out cookie without fabricating analytics/functional consent and displays scoped confirmation", async ({
    browser,
    baseURL,
  }) => {
    const context = await (browser as Browser).newContext({
      ...devices["Desktop Chrome"],
      baseURL,
      extraHTTPHeaders: { "x-vercel-ip-country": "DE" },
    });

    try {
      const page = await context.newPage();
      const recorded = await attachNetworkRecorder(page, baseURL!);

      await page.goto("", { waitUntil: "load" });
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.getByTestId("do-not-sell-share-link").click();
      const dialog = page.getByTestId("do-not-sell-share-modal");
      await expect(dialog).toBeVisible();

      await page.getByTestId("do-not-sell-share-confirm").click();
      const status = page.getByTestId("dnss-status-confirmed");
      await expect(status).toBeVisible();
      const statusText = await status.innerText();
      // Scoped copy: must not claim app.keploy.io or blanket 'active across keploy.io'
      expect(statusText).toContain("active on the Keploy blog");
      expect(statusText).not.toContain("active across keploy.io");
      expect(statusText).not.toContain("app.keploy.io");

      expect(await page.evaluate(() => document.cookie)).toContain("keploy_do_not_sell_share=1");
      expect(
        await page.evaluate(() => window.localStorage.getItem("cookieConsent")),
        "EEA DNSS opt-out must not fabricate analytics:true or functional:true in localStorage"
      ).toBeNull();

      await page.mouse.wheel(0, 400);
      await page.waitForTimeout(1200);
      expect(recorded.adRequests).toEqual([]);
      expect(recorded.gaRequests).toEqual([]);
      expect(recorded.clarityRequests).toEqual([]);
      expect(recorded.swgRequests).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test("pre-existing keploy_do_not_sell_share=1 cookie blocks all ad tags on first load even with stored marketing: true", async ({
    browser,
    baseURL,
  }) => {
    const context = await (browser as Browser).newContext({
      ...devices["Desktop Chrome"],
      baseURL,
      extraHTTPHeaders: { "x-vercel-ip-country": "US" },
    });
    const parsedBase = new URL(baseURL!);
    await context.addCookies([
      {
        name: "keploy_do_not_sell_share",
        value: "1",
        domain: parsedBase.hostname,
        path: "/",
      },
    ]);
    const storedAllGranted = makeStoredConsentJson({
      analytics: true,
      marketing: true,
      functional: true,
    });
    await context.addInitScript((consentValue: string) => {
      window.localStorage.setItem("cookieConsent", consentValue);
    }, storedAllGranted);

    try {
      const page = await context.newPage();
      const recorded = await attachNetworkRecorder(page, baseURL!);

      await page.goto("", { waitUntil: "load" });
      await page.waitForTimeout(1500);

      expect(
        recorded.adRequests,
        "keploy_do_not_sell_share=1 must override stored marketing: true"
      ).toEqual([]);
      await expect.poll(() => recorded.gaRequests.length).toBeGreaterThan(0);
      const rows = await readNormalizedDataLayer(page);
      assertGtagPrivacyRows(rows, false);
    } finally {
      await context.close();
    }
  });

  test("cross-tab analytics revocation emits gtag consent update denying analytics_storage and ad_storage", async ({
    browser,
    baseURL,
  }) => {
    const context = await (browser as Browser).newContext({
      ...devices["Desktop Chrome"],
      baseURL,
      extraHTTPHeaders: { "x-vercel-ip-country": "US" },
    });

    try {
      const page = await context.newPage();
      const recorded = await attachNetworkRecorder(page, baseURL!);

      await page.goto("", { waitUntil: "load" });
      await expect.poll(() => recorded.gaRequests.length).toBeGreaterThan(0);

      const revokedJson = makeStoredConsentJson({
        analytics: false,
        marketing: false,
        functional: false,
      });
      await page.evaluate((val: string) => {
        window.localStorage.setItem("cookieConsent", val);
        window.dispatchEvent(new StorageEvent("storage", { key: "cookieConsent", newValue: val }));
      }, revokedJson);

      await expect
        .poll(async () => {
          const rows = await readNormalizedDataLayer(page);
          return rows.some(
            (r) =>
              r[0] === "consent" &&
              r[1] === "update" &&
              (r[2] as Record<string, unknown>)?.analytics_storage === "denied" &&
              (r[2] as Record<string, unknown>)?.ad_storage === "denied"
          );
        })
        .toBe(true);
    } finally {
      await context.close();
    }
  });

  test("US + GPC visitor confirming Do Not Sell or Share dismisses the cookie banner in-page without reload", async ({
    browser,
    baseURL,
  }) => {
    const context = await (browser as Browser).newContext({
      ...devices["Desktop Chrome"],
      baseURL,
      extraHTTPHeaders: {
        "x-vercel-ip-country": "US",
        "Sec-GPC": "1",
      },
    });
    await context.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, "globalPrivacyControl", {
        get: () => true,
        configurable: true,
      });
    });

    try {
      const page = await context.newPage();
      const recorded = await attachNetworkRecorder(page, baseURL!);

      await page.goto("", { waitUntil: "load" });
      const banner = page.getByTestId("cookie-banner");
      await expect(banner).toBeVisible();
      await expect(banner.getByTestId("cookie-banner-dnss-note")).toHaveCount(0);

      await page.evaluate(() => {
        (window as unknown as { __noReloadSentinel?: boolean }).__noReloadSentinel = true;
      });

      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.getByTestId("do-not-sell-share-link").click();
      await expect(page.getByTestId("do-not-sell-share-modal")).toBeVisible();
      await page.getByTestId("do-not-sell-share-confirm").click();

      await expect(page.getByTestId("dnss-status-confirmed")).toBeVisible();
      await expect(page.getByTestId("cookie-banner")).toHaveCount(0);
      expect(
        await page.evaluate(
          () => (window as unknown as { __noReloadSentinel?: boolean }).__noReloadSentinel === true
        ),
        "Confirming opt-out when marketing was already off under GPC should not reload the page"
      ).toBe(true);
      expect(await page.evaluate(() => document.cookie)).toContain("keploy_do_not_sell_share=1");
      expect(await page.evaluate(() => window.localStorage.getItem("cookieConsent"))).toBeNull();
      expect(recorded.adRequests).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test("stale Cookie settings modal opened before cross-tab Do Not Sell or Share opt-out keeps opt-out intact on untouched Save", async ({
    browser,
    baseURL,
  }) => {
    const context = await (browser as Browser).newContext({
      ...devices["Desktop Chrome"],
      baseURL,
      extraHTTPHeaders: { "x-vercel-ip-country": "US" },
    });
    const parsedBase = new URL(baseURL!);

    try {
      const page = await context.newPage();
      const recorded = await attachNetworkRecorder(page, baseURL!);

      await page.goto("", { waitUntil: "load" });
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.getByTestId("footer-cookie-settings").click();

      const prefsDialog = page.getByRole("dialog");
      await expect(prefsDialog).toBeVisible();
      await expect(prefsDialog.getByTestId("cookie-toggle-marketing")).toHaveAttribute(
        "aria-checked",
        "true"
      );

      // Simulate another tab confirming Do Not Sell or Share while this modal stays open
      await context.addCookies([
        {
          name: "keploy_do_not_sell_share",
          value: "1",
          domain: parsedBase.hostname,
          path: "/",
        },
      ]);
      recorded.adRequests.length = 0;

      // Clicking Save My Preferences untouched must preserve the opt-out cookie and save marketing: false
      await prefsDialog.getByRole("button", { name: "Save My Preferences" }).click();
      await expect(prefsDialog).toBeHidden();
      await page.waitForTimeout(800);

      expect(
        await page.evaluate(() => document.cookie),
        "Untouched Save in a stale modal must keep keploy_do_not_sell_share=1"
      ).toContain("keploy_do_not_sell_share=1");
      const saved = await page.evaluate(() =>
        JSON.parse(window.localStorage.getItem("cookieConsent") || "null")
      );
      expect(saved?.marketing).toBe(false);
      expect(recorded.adRequests).toEqual([]);

      // Reload confirms zero ad requests fire after the stale-modal Save
      await page.reload({ waitUntil: "load" });
      await page.waitForTimeout(1500);
      expect(await page.evaluate(() => document.cookie)).toContain("keploy_do_not_sell_share=1");
      expect(recorded.adRequests).toEqual([]);
    } finally {
      await context.close();
    }
  });
});
