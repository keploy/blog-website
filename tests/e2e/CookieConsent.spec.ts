import { test, expect, devices, type Browser, type Page, type Route } from "@playwright/test";

const TRACKER_RULES: ReadonlyArray<{
  name: string;
  category: "analytics" | "marketing" | "functional";
  pattern: RegExp;
}> = [
  { name: "google-analytics", category: "analytics", pattern: /googletagmanager\.com\/gtag\/js\?id=G-GYS09X6KHS/i },
  { name: "clarity", category: "analytics", pattern: /clarity\.ms\/tag\/jymj0ktwcp/i },
  { name: "keploy-telemetry", category: "analytics", pattern: /telemetry\.keploy\.io\/sessions\/sdk\.js/i },
  { name: "keploy-ui-capture", category: "analytics", pattern: /\/ui\/v1\/ingest/i },
  { name: "linkedin", category: "marketing", pattern: /snap\.licdn\.com|px\.ads\.linkedin/i },
  { name: "apollo", category: "marketing", pattern: /assets\.apollo\.io/i },
  { name: "reader-manager", category: "functional", pattern: /news\.google\.com\/swg/i },
];

const ALLOWED_STATIC_MEDIA_HOSTS = new Set([
  "keploy-devrel.s3.us-west-2.amazonaws.com",
  "wp.keploy.io",
  "secure.gravatar.com",
  "pbs.twimg.com",
  "keploy.io",
  "api.github.com",
  "marketplace.visualstudio.com",
]);

interface RecordedTracker {
  name: string;
  category: "analytics" | "marketing" | "functional";
  url: string;
}

interface GuardState {
  recorded: RecordedTracker[];
  unmapped: string[];
}

function matchTracker(url: string): RecordedTracker | null {
  for (const rule of TRACKER_RULES) {
    if (rule.pattern.test(url)) {
      return { name: rule.name, category: rule.category, url };
    }
  }
  return null;
}

async function attachTrackerGuard(page: Page, baseURL: string): Promise<GuardState> {
  const state: GuardState = { recorded: [], unmapped: [] };
  const ownOrigin = new URL(baseURL).origin;
  const graphqlOrigin = new URL(process.env.PLAYWRIGHT_GRAPHQL_URL || "http://localhost:4000/graphql").origin;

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
    // Check trackers BEFORE graphqlOrigin because the local UI capture stub shares graphqlOrigin (/ui/v1/ingest).
    const hit = matchTracker(url);
    if (hit) {
      state.recorded.push(hit);
      await route.abort();
      return;
    }
    if (parsed.origin === graphqlOrigin && parsed.pathname.startsWith("/graphql")) {
      await route.continue();
      return;
    }
    if (ALLOWED_STATIC_MEDIA_HOSTS.has(parsed.hostname.toLowerCase())) {
      await route.fulfill({ status: 200, contentType: "image/svg+xml", body: "" });
      return;
    }
    state.unmapped.push(url);
    await route.abort();
  });
  return state;
}

async function interactAndScroll(page: Page): Promise<void> {
  await page.mouse.wheel(0, 700);
  await page.keyboard.press("ArrowDown");
}

async function assertPreferencesModalDisclosures(page: Page): Promise<void> {
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  const modalText = await dialog.innerText();
  for (const expectedText of [
    "Your preferences apply across keploy.io",
    "Consent mode (session cookie) — records the consent defaults for your visit",
    "Google Analytics — website traffic and event measurement",
    "Microsoft Clarity — session heatmaps and interaction analytics",
    "Convert",
    "Keploy Session Telemetry (telemetry.keploy.io)",
    "Keploy UI capture: masked session recording",
    "Meta Pixel",
    "LinkedIn Insight Tag",
    "Apollo",
    "RB2B",
    "Vector",
    "Chatwoot — support chat widget on keploy.io",
    "Google Reader Revenue Manager — reader engagement tools on blog pages",
    "Storylane — interactive product demo on keploy.io/plugins",
    "YouTube (privacy-enhanced) — embedded videos on keploy.io/thank-you and keploy.io/affiliates-program",
  ]) {
    expect(modalText, `Preferences modal must disclose site-wide scope/tool: ${expectedText}`).toContain(expectedText);
  }
  for (const forbidden of [
    "G-TLL6DW2H6N",
    "G-GYS09X6KHS",
    "iu0391ggta",
    "jymj0ktwcp",
    "cookieConsent",
    "cookie_notice_dismissed_v1",
    "keploy_consent_forward_pending_v1",
    "keploy_consent_mode",
    "In the European Economic Area, the United Kingdom, and Switzerland",
    "records whether opt-in or opt-out defaults apply to your visit",
    "Do Not Track",
  ]) {
    expect(modalText, `Preferences modal must not expose internal ID/storage key or regional claim under NONE: ${forbidden}`).not.toContain(forbidden);
  }
  const policyLink = dialog.locator('a[href="https://keploy.io/legal/cookie-policy"]');
  await expect(policyLink).toBeVisible();
  await expect(policyLink).toHaveAttribute("href", "https://keploy.io/legal/cookie-policy");
}

test.describe("blog-website cookie consent gating", () => {
  test("unknown location (no geo or upstream header): defaults to opt_out under NONE with notice banner and trackers enabled", async ({
    browser,
    baseURL,
  }) => {
    const context = await (browser as Browser).newContext({
      ...devices["Desktop Chrome"],
      baseURL,
      extraHTTPHeaders: { "cf-ipcountry": "US" },
    });
    try {
      const page = await context.newPage();
      const guard = await attachTrackerGuard(page, baseURL!);

      const res = await page.goto("", { waitUntil: "load" });
      expect(res?.headers()["cache-control"]).toBe("private, no-store, no-cache, must-revalidate");
      await expect(page.getByTestId("cookie-banner")).toBeVisible();
      await expect(page.getByTestId("cookie-banner-opt-out")).toHaveText("Opt out");
      await expect(page.getByTestId("cookie-banner-manage")).toHaveText("Manage");
      await expect(page.getByTestId("cookie-banner-ok")).toHaveText("OK");

      const cookieStr = await page.evaluate(() => document.cookie);
      expect(cookieStr).toContain("keploy_consent_mode=opt_out");
      expect(cookieStr).not.toContain("keploy_consent_mode=opt_in");

      await interactAndScroll(page);
      await expect
        .poll(
          () => {
            const names = new Set(guard.recorded.map((r) => r.name));
            return {
              ga: names.has("google-analytics"),
              clarity: names.has("clarity"),
              telemetry: names.has("keploy-telemetry"),
              uiCapture: names.has("keploy-ui-capture"),
              linkedin: names.has("linkedin"),
              apollo: names.has("apollo"),
              rrm: names.has("reader-manager"),
            };
          },
          { timeout: 20_000, message: "unknown location under default NONE must load all blog trackers" }
        )
        .toEqual({
          ga: true,
          clarity: true,
          telemetry: true,
          uiCapture: true,
          linkedin: true,
          apollo: true,
          rrm: true,
        });
      expect(guard.unmapped, "zero unmapped external requests").toEqual([]);
    } finally {
      await context.close();
    }
  });

  test("EU header (DE): default NONE serves opt_out with tracking ON, and Opt out blocks all trackers across reload", async ({
    browser,
    baseURL,
  }) => {
    const context = await (browser as Browser).newContext({
      ...devices["Desktop Chrome"],
      baseURL,
      locale: "de-DE",
      timezoneId: "Europe/Berlin",
      extraHTTPHeaders: { "x-vercel-ip-country": "DE" },
    });
    try {
      const page = await context.newPage();
      const guard = await attachTrackerGuard(page, baseURL!);

      await page.route("**/consent-choice", async (route: Route) => {
        await route.fulfill({ status: 404, body: "standalone" });
      });

      const res = await page.goto("", { waitUntil: "load" });
      expect(res?.headers()["cache-control"]).toBe("private, no-store, no-cache, must-revalidate");
      await expect(page.getByTestId("cookie-banner")).toBeVisible();
      await expect(page.getByTestId("cookie-banner-opt-out")).toHaveText("Opt out");
      await expect(page.getByTestId("cookie-banner-manage")).toHaveText("Manage");
      await expect(page.getByTestId("cookie-banner-ok")).toHaveText("OK");

      const cookieStr = await page.evaluate(() => document.cookie);
      expect(cookieStr).toContain("keploy_consent_mode=opt_out");
      expect(cookieStr).not.toContain("keploy_consent_mode=opt_in");

      await interactAndScroll(page);
      await expect
        .poll(
          () => {
            const names = new Set(guard.recorded.map((r) => r.name));
            return {
              ga: names.has("google-analytics"),
              clarity: names.has("clarity"),
              telemetry: names.has("keploy-telemetry"),
              uiCapture: names.has("keploy-ui-capture"),
              linkedin: names.has("linkedin"),
              apollo: names.has("apollo"),
              rrm: names.has("reader-manager"),
            };
          },
          { timeout: 20_000, message: "DE visitor under default NONE must load all blog trackers by default" }
        )
        .toEqual({
          ga: true,
          clarity: true,
          telemetry: true,
          uiCapture: true,
          linkedin: true,
          apollo: true,
          rrm: true,
        });
      expect(guard.unmapped, "zero unmapped external requests for DE visitor").toEqual([]);

      // Clicking Opt out suppresses all trackers and persists across reload.
      guard.recorded.length = 0;
      guard.unmapped.length = 0;
      await Promise.all([
        page.waitForEvent("load"),
        page.getByTestId("cookie-banner-opt-out").click(),
      ]);
      await expect(page.getByTestId("cookie-banner")).toHaveCount(0);

      await interactAndScroll(page);
      await page.waitForTimeout(4500);
      expect(guard.recorded, "zero tracker requests after DE Opt out").toEqual([]);
      expect(guard.unmapped, "zero unmapped requests after DE Opt out").toEqual([]);

      guard.recorded.length = 0;
      guard.unmapped.length = 0;
      await page.reload({ waitUntil: "load" });
      await interactAndScroll(page);
      await page.waitForTimeout(4500);
      expect(guard.recorded, "zero tracker requests after DE Opt out + reload").toEqual([]);
      expect(guard.unmapped, "zero unmapped requests after DE Opt out + reload").toEqual([]);
    } finally {
      await context.close();
    }
  });

  test("explicit opt_in cookie: pre-consent loads zero trackers, Accept All loads all categories, and footer Cookie settings -> Reject All withdraws", async ({
    browser,
    baseURL,
  }) => {
    const context = await (browser as Browser).newContext({
      ...devices["Desktop Chrome"],
      baseURL,
      locale: "de-DE",
      timezoneId: "Europe/Berlin",
      extraHTTPHeaders: {
        "x-vercel-ip-country": "DE",
        "x-keploy-upstream-consent-mode": "opt_in",
      },
    });
    try {
      await context.addCookies([
        { name: "keploy_consent_mode", value: "opt_in", url: baseURL! },
      ]);
      const page = await context.newPage();
      const guard = await attachTrackerGuard(page, baseURL!);

      await page.goto("", { waitUntil: "load" });
      await expect(page.getByTestId("cookie-banner")).toBeVisible();
      await expect(page.getByTestId("cookie-banner-accept-all")).toBeVisible();
      await interactAndScroll(page);
      await page.waitForTimeout(3500);
      expect(guard.recorded, "zero trackers pre-consent under explicit opt_in cookie").toEqual([]);

      await page.getByRole("button", { name: "Accept All" }).click();
      await expect(page.getByTestId("cookie-banner")).toHaveCount(0);

      await interactAndScroll(page);
      await expect
        .poll(
          () => {
            const names = new Set(guard.recorded.map((r) => r.name));
            return {
              ga: names.has("google-analytics"),
              clarity: names.has("clarity"),
              telemetry: names.has("keploy-telemetry"),
              uiCapture: names.has("keploy-ui-capture"),
              linkedin: names.has("linkedin"),
              apollo: names.has("apollo"),
              rrm: names.has("reader-manager"),
            };
          },
          { timeout: 20_000, message: "Accept All must load all optional blog trackers" }
        )
        .toEqual({
          ga: true,
          clarity: true,
          telemetry: true,
          uiCapture: true,
          linkedin: true,
          apollo: true,
          rrm: true,
        });
      expect(guard.unmapped, "zero unmapped requests after Accept All").toEqual([]);

      // Withdraw via footer "Cookie settings" -> Reject All (triggers immediate reload).
      const footerBtn = page.getByTestId("footer-cookie-settings");
      await footerBtn.scrollIntoViewIfNeeded();
      await expect(footerBtn).toBeVisible();
      await footerBtn.click();
      await expect(page.getByRole("heading", { name: "Customize Consent Preferences" })).toBeVisible();
      await assertPreferencesModalDisclosures(page);

      guard.recorded.length = 0;
      guard.unmapped.length = 0;
      await Promise.all([
        page.waitForEvent("load"),
        page.getByRole("button", { name: "Reject All" }).click(),
      ]);

      await interactAndScroll(page);
      await page.waitForTimeout(4500);
      expect(guard.recorded, "zero tracker requests after footer withdrawal").toEqual([]);
      expect(guard.unmapped, "zero unmapped requests after footer withdrawal").toEqual([]);
    } finally {
      await context.close();
    }
  });

  test("blog post page (DE): default opt_out can Opt out, category grant is scoped, and footer Cookie settings withdraws", async ({
    browser,
    baseURL,
  }) => {
    const postUrl = `${baseURL!.replace(/\/$/, "")}/technology/understanding-api-testing-with-keploy`;
    const context = await (browser as Browser).newContext({
      ...devices["Desktop Chrome"],
      baseURL,
      locale: "de-DE",
      timezoneId: "Europe/Berlin",
      extraHTTPHeaders: { "x-vercel-ip-country": "DE" },
    });
    try {
      const page = await context.newPage();
      const guard = await attachTrackerGuard(page, baseURL!);

      await page.route("**/consent-choice", async (route: Route) => {
        await route.fulfill({ status: 404, body: "standalone" });
      });

      await page.goto(postUrl, { waitUntil: "load" });
      await expect(page.getByTestId("post-content")).toBeVisible();
      await expect(page.getByTestId("cookie-banner")).toBeVisible();
      const cookieStr = await page.evaluate(() => document.cookie);
      expect(cookieStr).toContain("keploy_consent_mode=opt_out");

      // Opt out via banner triggers reload and suppresses all trackers.
      await Promise.all([
        page.waitForEvent("load"),
        page.getByTestId("cookie-banner-opt-out").click(),
      ]);
      await expect(page.getByTestId("post-content")).toBeVisible();
      await expect(page.getByTestId("cookie-banner")).toHaveCount(0);

      guard.recorded.length = 0;
      guard.unmapped.length = 0;
      await page.reload({ waitUntil: "load" });
      await expect(page.getByTestId("post-content")).toBeVisible();
      await interactAndScroll(page);
      await page.waitForTimeout(4500);
      expect(guard.recorded, "zero tracker requests on post page after Opt out").toEqual([]);
      expect(guard.unmapped, "zero unmapped requests on post page after Opt out").toEqual([]);

      // Grant Analytics only via footer Cookie settings on the post page.
      const footerBtn = page.getByTestId("footer-cookie-settings");
      await footerBtn.scrollIntoViewIfNeeded();
      await expect(footerBtn).toBeVisible();
      await footerBtn.click();
      await expect(page.getByRole("heading", { name: "Customize Consent Preferences" })).toBeVisible();
      await assertPreferencesModalDisclosures(page);
      await page.getByTestId("cookie-toggle-analytics").click();
      await page.getByRole("button", { name: "Save My Preferences" }).click();

      await interactAndScroll(page);
      await expect
        .poll(
          () => {
            const names = new Set(guard.recorded.map((r) => r.name));
            return {
              ga: names.has("google-analytics"),
              clarity: names.has("clarity"),
              telemetry: names.has("keploy-telemetry"),
              uiCapture: names.has("keploy-ui-capture"),
            };
          },
          { timeout: 20_000, message: "Analytics-only grant on post page must load analytics tools" }
        )
        .toEqual({ ga: true, clarity: true, telemetry: true, uiCapture: true });
      const nonAnalytics = guard.recorded.filter((r) => r.category !== "analytics");
      expect(nonAnalytics, "Analytics-only grant on post page must not load marketing or functional tools").toEqual([]);
      expect(guard.unmapped, "zero unmapped requests on post page with analytics only").toEqual([]);

      // Withdraw via footer Cookie settings -> Reject All.
      await footerBtn.scrollIntoViewIfNeeded();
      await footerBtn.click();
      await expect(page.getByTestId("cookie-toggle-analytics")).toHaveAttribute("aria-checked", "true");
      await expect(page.getByTestId("cookie-toggle-marketing")).toHaveAttribute("aria-checked", "false");
      await expect(page.getByTestId("cookie-toggle-functional")).toHaveAttribute("aria-checked", "false");

      guard.recorded.length = 0;
      guard.unmapped.length = 0;
      await Promise.all([
        page.waitForEvent("load"),
        page.getByRole("button", { name: "Reject All" }).click(),
      ]);
      await interactAndScroll(page);
      await page.waitForTimeout(4500);
      expect(guard.recorded, "zero tracker requests on post page after withdrawal").toEqual([]);
      expect(guard.unmapped, "zero unmapped requests on post page after withdrawal").toEqual([]);
    } finally {
      await context.close();
    }
  });

  test("single writer rule (I1): proxy-hop upstream header skips writing keploy_consent_mode and never downgrades opt_in", async ({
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
      await context.addCookies([
        { name: "keploy_consent_mode", value: "opt_in", url: baseURL! },
      ]);
      const page = await context.newPage();
      const guard = await attachTrackerGuard(page, baseURL!);

      const response = await page.goto("", { waitUntil: "load" });
      const setCookies = (await response!.headersArray())
        .filter((h) => h.name.toLowerCase() === "set-cookie")
        .map((h) => h.value);
      expect(
        setCookies.filter((v) => v.includes("keploy_consent_mode")),
        "blog middleware must skip writing keploy_consent_mode when upstream header is present"
      ).toEqual([]);

      await expect(page.getByTestId("cookie-banner")).toBeVisible();
      const cookieStr = await page.evaluate(() => document.cookie);
      expect(cookieStr).toContain("keploy_consent_mode=opt_in");
      expect(cookieStr).not.toContain("keploy_consent_mode=opt_out");

      await interactAndScroll(page);
      await page.waitForTimeout(4500);
      expect(guard.recorded, "zero trackers when upstream header requires opt_in").toEqual([]);
      expect(guard.unmapped, "zero unmapped requests when upstream header requires opt_in").toEqual([]);
    } finally {
      await context.close();
    }
  });

  test("Next.js data request with US geo and no upstream header never downgrades opt_in cookie", async ({
    browser,
    baseURL,
  }) => {
    const context = await (browser as Browser).newContext({
      ...devices["Desktop Chrome"],
      baseURL,
      locale: "de-DE",
      timezoneId: "Europe/Berlin",
    });
    try {
      await context.addCookies([
        { name: "keploy_consent_mode", value: "opt_in", url: baseURL! },
      ]);
      const page = await context.newPage();
      const guard = await attachTrackerGuard(page, baseURL!);

      // Initial upstream-managed document response preserves keploy_consent_mode=opt_in.
      await context.setExtraHTTPHeaders({
        "x-vercel-ip-country": "DE",
        "x-keploy-upstream-consent-mode": "opt_in",
      });
      await page.goto("", { waitUntil: "load" });
      await expect(page.getByTestId("cookie-banner")).toBeVisible();
      expect(await page.evaluate(() => document.cookie)).toContain("keploy_consent_mode=opt_in");

      const buildId = await page.evaluate(
        () => (window as unknown as { __NEXT_DATA__?: { buildId?: string } }).__NEXT_DATA__?.buildId || ""
      );
      expect(buildId.length, "expected live Next.js buildId").toBeGreaterThan(0);

      // Subsequent /blog/_next/data/*.json requests with US geo and NO upstream header must NOT write opt_out.
      await context.setExtraHTTPHeaders({});
      const base = baseURL!.replace(/\/$/, "");
      const dataUrl = `${base}/_next/data/${buildId}/technology.json`;

      const getDataWithHeader = await context.request.get(dataUrl, {
        headers: {
          "x-vercel-ip-country": "US",
          "x-nextjs-data": "1",
        },
      });
      expect(getDataWithHeader.status()).toBe(200);
      const sc1 = getDataWithHeader
        .headersArray()
        .filter((h) => h.name.toLowerCase() === "set-cookie")
        .map((h) => h.value);
      expect(
        sc1.filter((v) => v.includes("keploy_consent_mode")),
        "GET /_next/data with x-nextjs-data must not set keploy_consent_mode"
      ).toEqual([]);

      const getDataBrowserFetch = await context.request.get(dataUrl, {
        headers: {
          "x-vercel-ip-country": "US",
          "sec-fetch-dest": "empty",
          "sec-fetch-mode": "cors",
        },
      });
      expect(getDataBrowserFetch.status()).toBe(200);
      const scNoHdr = getDataBrowserFetch
        .headersArray()
        .filter((h) => h.name.toLowerCase() === "set-cookie")
        .map((h) => h.value);
      expect(
        scNoHdr.filter((v) => v.includes("keploy_consent_mode")),
        "browser fetch GET /_next/data without x-nextjs-data must not set keploy_consent_mode"
      ).toEqual([]);

      const headDataNoHeader = await context.request.head(dataUrl, {
        headers: { "x-vercel-ip-country": "US" },
      });
      expect(headDataNoHeader.status()).toBe(200);
      const sc2 = headDataNoHeader
        .headersArray()
        .filter((h) => h.name.toLowerCase() === "set-cookie")
        .map((h) => h.value);
      expect(
        sc2.filter((v) => v.includes("keploy_consent_mode")),
        "HEAD /_next/data without x-nextjs-data must not set keploy_consent_mode"
      ).toEqual([]);

      const cookies = (await context.cookies()).filter((c) => c.name === "keploy_consent_mode");
      expect(cookies.length).toBeGreaterThan(0);
      for (const c of cookies) {
        expect(c.value).toBe("opt_in");
      }
      const docCookie = await page.evaluate(() => document.cookie);
      expect(docCookie).toContain("keploy_consent_mode=opt_in");
      expect(docCookie).not.toContain("keploy_consent_mode=opt_out");

      await interactAndScroll(page);
      await page.waitForTimeout(3000);
      expect(guard.recorded, "zero trackers after data fetches").toEqual([]);
      expect(guard.unmapped, "zero unmapped requests after data fetches").toEqual([]);
    } finally {
      await context.close();
    }
  });

  test("opt-out mode (US): truthful notice banner with Opt out / Manage / OK, OK uses separate key, and Opt out blocks all trackers + expires cookies", async ({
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
      const guard = await attachTrackerGuard(page, baseURL!);
      const consentPosts: unknown[] = [];

      await page.route("**/consent-choice", async (route: Route) => {
        consentPosts.push(route.request().postDataJSON());
        await route.fulfill({ status: 404, body: "standalone" });
      });

      const firstRes = await page.goto("", { waitUntil: "load" });
      expect(firstRes?.headers()["cache-control"]).toBe("private, no-store, no-cache, must-revalidate");

      const banner = page.getByTestId("cookie-banner");
      await expect(banner).toBeVisible();
      const bannerText = await banner.innerText();
      expect(bannerText).toContain("identifying visiting companies or individuals");
      expect(bannerText).toContain("You can opt out or manage your preferences at any time");
      await expect(page.getByTestId("cookie-banner-opt-out")).toHaveText("Opt out");
      await expect(page.getByTestId("cookie-banner-manage")).toHaveText("Manage");
      await expect(page.getByTestId("cookie-banner-ok")).toHaveText("OK");

      // Default-on loads all optional categories without clicking anything.
      await interactAndScroll(page);
      await expect
        .poll(
          () => {
            const names = new Set(guard.recorded.map((r) => r.name));
            return {
              ga: names.has("google-analytics"),
              clarity: names.has("clarity"),
              telemetry: names.has("keploy-telemetry"),
              uiCapture: names.has("keploy-ui-capture"),
              linkedin: names.has("linkedin"),
              apollo: names.has("apollo"),
              rrm: names.has("reader-manager"),
            };
          },
          { timeout: 20_000, message: "opt_out default-on must load all blog trackers" }
        )
        .toEqual({
          ga: true,
          clarity: true,
          telemetry: true,
          uiCapture: true,
          linkedin: true,
          apollo: true,
          rrm: true,
        });

      // Clicking OK writes ONLY cookie_notice_dismissed_v1 = "1" — never cookieConsent or keploy_consent_choice!
      await page.getByTestId("cookie-banner-ok").click();
      await expect(banner).toHaveCount(0);
      const afterOk = await page.evaluate(() => ({
        dismissed: window.localStorage.getItem("cookie_notice_dismissed_v1"),
        consent: window.localStorage.getItem("cookieConsent"),
        cookies: document.cookie,
      }));
      expect(afterOk.dismissed).toBe("1");
      expect(afterOk.consent).toBeNull();
      expect(afterOk.cookies).not.toContain("keploy_consent_choice=");
      expect(consentPosts).toEqual([]);

      // Reloading keeps banner dismissed and emits ZERO Set-Cookie for unchanged keploy_consent_mode.
      const secondRes = await page.reload({ waitUntil: "load" });
      const secondSetCookies = (await secondRes!.headersArray())
        .filter((h) => h.name.toLowerCase() === "set-cookie")
        .map((h) => h.value);
      expect(secondSetCookies.filter((v) => v.includes("keploy_consent_mode"))).toEqual([]);
      await expect(banner).toHaveCount(0);

      // Seed ad & analytics cookies, then open Cookie settings and click Reject All (Opt out).
      await page.evaluate(() => {
        document.cookie = "_fbp=fb.1.123; Path=/";
        document.cookie = "_fbc=fb.1.456; Path=/";
        document.cookie = "_gcl_aw=GCL.1; Path=/";
        document.cookie = "_ga=GA1.1.789; Path=/";
      });

      const footerSettings = page.getByTestId("footer-cookie-settings");
      await footerSettings.scrollIntoViewIfNeeded();
      await footerSettings.click();

      guard.recorded.length = 0;
      guard.unmapped.length = 0;
      await Promise.all([
        page.waitForEvent("load"),
        page.getByRole("button", { name: "Reject All" }).click(),
      ]);

      expect(consentPosts.length).toBeGreaterThanOrEqual(1);
      expect(consentPosts[0]).toEqual({ analytics: false, marketing: false, functional: false });
      for (const body of consentPosts) {
        expect(body).toEqual({ analytics: false, marketing: false, functional: false });
      }
      const afterOptOutCookies = await page.evaluate(() => document.cookie);
      expect(afterOptOutCookies).toContain("keploy_consent_choice=v1:a0m0f0");
      expect(afterOptOutCookies).toContain("keploy_do_not_sell_share=1");
      expect(afterOptOutCookies).not.toContain("_fbp=");
      expect(afterOptOutCookies).not.toContain("_fbc=");
      expect(afterOptOutCookies).not.toContain("_gcl_aw=");
      expect(afterOptOutCookies).not.toContain("_ga=");

      await interactAndScroll(page);
      await page.waitForTimeout(4500);
      expect(guard.recorded, "zero tracker requests after opt-out").toEqual([]);
    } finally {
      await context.close();
    }
  });

  test("GPC (T6): disables marketing pixels, Google Ads signals, and UI capture, expires ad cookies while preserving _ga, and emits gpc in /blog-mql; DNT is ignored identically to no header", async ({
    browser,
    baseURL,
  }) => {
    const postUrl = `${baseURL!.replace(/\/$/, "")}/technology/understanding-api-testing-with-keploy`;

    // 1. GPC active: blocks marketing pixels, Google Ads signals, and UI capture;
    // keeps GA4/Clarity active; expires ad cookies while preserving _ga; emits gpc: true in /blog-mql.
    const gpcContext = await (browser as Browser).newContext({
      ...devices["Desktop Chrome"],
      viewport: { width: 1600, height: 1000 },
      baseURL,
      extraHTTPHeaders: { "x-vercel-ip-country": "US" },
    });
    try {
      const page = await gpcContext.newPage();
      await page.addInitScript(() => {
        Object.defineProperty(navigator, "globalPrivacyControl", { get: () => true });
        document.cookie = "_fbp=fb.1.test; Path=/";
        document.cookie = "_fbc=fb.1.click; Path=/";
        document.cookie = "_gcl_aw=GCL.test; Path=/";
        document.cookie = "_ga=GA1.1.keepme; Path=/";
        (window as unknown as { grecaptcha?: unknown }).grecaptcha = {
          enterprise: {
            ready: (cb: () => void) => cb(),
            execute: async () => "e2e-stub-token",
          },
        };
      });

      const guard = await attachTrackerGuard(page, baseURL!);
      const leadRequests: Array<Record<string, unknown>> = [];
      await page.route("https://www.google.com/recaptcha/enterprise.js*", (route) =>
        route.fulfill({ status: 200, contentType: "application/javascript", body: "" })
      );
      await page.route("**/blog-mql", async (route) => {
        leadRequests.push(route.request().postDataJSON());
        await route.fulfill({ status: 200, contentType: "application/json", body: '{"success":true}' });
      });
      await page.route("**/blog-lead-notify", async (route) => {
        await route.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true}' });
      });

      await page.goto(postUrl, { waitUntil: "load" });
      await interactAndScroll(page);

      // Analytics (GA4 & Clarity) still run under GPC.
      await expect
        .poll(
          () => {
            const names = new Set(guard.recorded.map((r) => r.name));
            return { ga: names.has("google-analytics"), clarity: names.has("clarity") };
          },
          { timeout: 15_000, message: "GA4 and Clarity should load under GPC" }
        )
        .toEqual({ ga: true, clarity: true });

      await page.waitForTimeout(3000);
      const names = new Set(guard.recorded.map((r) => r.name));
      expect(names.has("linkedin"), "LinkedIn must be blocked under GPC").toBe(false);
      expect(names.has("apollo"), "Apollo must be blocked under GPC").toBe(false);
      expect(names.has("keploy-ui-capture"), "KeployUICapture must be blocked under GPC").toBe(false);

      // Google Consent Mode v2 denied all ad_* signals.
      const consentObj = await page.evaluate(() => {
        const dl = (window as unknown as { dataLayer?: unknown[] }).dataLayer || [];
        for (const item of dl) {
          const arr = Array.from(item as ArrayLike<unknown>);
          if (arr[0] === "consent" && arr[1] === "default") {
            return (arr[2] ?? null) as Record<string, string> | null;
          }
        }
        return null;
      });
      expect(consentObj).toBeTruthy();
      expect(consentObj!.analytics_storage).toBe("granted");
      expect(consentObj!.ad_storage).toBe("denied");
      expect(consentObj!.ad_user_data).toBe("denied");
      expect(consentObj!.ad_personalization).toBe("denied");

      // Ad cookies expired on mount while _ga remained intact.
      const cookies = await page.evaluate(() => document.cookie);
      expect(cookies).not.toContain("_fbp=");
      expect(cookies).not.toContain("_fbc=");
      expect(cookies).not.toContain("_gcl_aw=");
      expect(cookies).toContain("_ga=GA1.1.keepme");

      // Preferences modal displays GPC notice and locks Marketing switch OFF.
      await page.getByTestId("cookie-banner-manage").click();
      await expect(page.getByTestId("cookie-marketing-signal-notice")).toBeVisible();
      await expect(page.getByTestId("cookie-marketing-signal-notice")).toContainText("Global Privacy Control");
      await expect(page.getByTestId("cookie-toggle-marketing")).toHaveAttribute("aria-checked", "false");
      await expect(page.getByTestId("cookie-toggle-marketing")).toBeDisabled();
      await page.getByRole("button", { name: "Close" }).click();
      await page.getByTestId("cookie-banner-ok").click();

      // Submitting newsletter form emits explicit JSON consent & gpc (without dnt) to /blog-mql.
      const form = page.locator("form", { has: page.getByPlaceholder("Full Name") }).first();
      await form.scrollIntoViewIfNeeded();
      await form.getByPlaceholder("Full Name").fill("Privacy Tester");
      await form.getByPlaceholder("Email").fill("privacy@keploy.io");
      await form.getByPlaceholder("Company Name").fill("Keploy");
      await form.locator('button[type="submit"]').click();

      await expect.poll(() => leadRequests.length, { timeout: 10_000 }).toBeGreaterThan(0);
      expect(leadRequests[0].marketingConsent).toBe(false);
      expect(leadRequests[0].consentSource).toBe("default");
      expect(leadRequests[0].gpc).toBe(true);
      expect("dnt" in leadRequests[0]).toBe(false);
    } finally {
      await gpcContext.close();
    }

    // 2. DNT: 1 + navigator.doNotTrack = "1": ignored identically to no header
    // (no keploy_dnt cookie, trackers & UI capture load, ad_* granted, marketingConsent: true, no dnt field).
    const dntContext = await (browser as Browser).newContext({
      ...devices["Desktop Chrome"],
      viewport: { width: 1600, height: 1000 },
      baseURL,
      extraHTTPHeaders: {
        "x-vercel-ip-country": "US",
        dnt: "1",
      },
    });
    try {
      const page = await dntContext.newPage();
      await page.addInitScript(() => {
        Object.defineProperty(navigator, "doNotTrack", { get: () => "1" });
        document.cookie = "_fbp=fb.1.dntkeep; Path=/";
        document.cookie = "_fbc=fb.1.dntclick; Path=/";
        document.cookie = "_gcl_aw=GCL.dntkeep; Path=/";
        document.cookie = "_ga=GA1.1.dntkeep; Path=/";
        (window as unknown as { grecaptcha?: unknown }).grecaptcha = {
          enterprise: {
            ready: (cb: () => void) => cb(),
            execute: async () => "e2e-stub-token",
          },
        };
      });

      const guard = await attachTrackerGuard(page, baseURL!);
      const leadRequests: Array<Record<string, unknown>> = [];
      await page.route("https://www.google.com/recaptcha/enterprise.js*", (route) =>
        route.fulfill({ status: 200, contentType: "application/javascript", body: "" })
      );
      await page.route("**/blog-mql", async (route) => {
        leadRequests.push(route.request().postDataJSON());
        await route.fulfill({ status: 200, contentType: "application/json", body: '{"success":true}' });
      });
      await page.route("**/blog-lead-notify", async (route) => {
        await route.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true}' });
      });

      await page.goto(postUrl, { waitUntil: "load" });
      await interactAndScroll(page);

      // All trackers including LinkedIn, Apollo, and KeployUICapture load normally under DNT.
      await expect
        .poll(
          () => {
            const names = new Set(guard.recorded.map((r) => r.name));
            return {
              ga: names.has("google-analytics"),
              clarity: names.has("clarity"),
              linkedin: names.has("linkedin"),
              apollo: names.has("apollo"),
              uiCapture: names.has("keploy-ui-capture"),
            };
          },
          { timeout: 20_000, message: "DNT: 1 must NOT block analytics, marketing pixels, or UI capture" }
        )
        .toEqual({
          ga: true,
          clarity: true,
          linkedin: true,
          apollo: true,
          uiCapture: true,
        });

      // Google Consent Mode v2 grants all ad_* signals under DNT.
      const consentObj = await page.evaluate(() => {
        const dl = (window as unknown as { dataLayer?: unknown[] }).dataLayer || [];
        for (const item of dl) {
          const arr = Array.from(item as ArrayLike<unknown>);
          if (arr[0] === "consent" && arr[1] === "default") {
            return (arr[2] ?? null) as Record<string, string> | null;
          }
        }
        return null;
      });
      expect(consentObj).toBeTruthy();
      expect(consentObj!.analytics_storage).toBe("granted");
      expect(consentObj!.ad_storage).toBe("granted");
      expect(consentObj!.ad_user_data).toBe("granted");
      expect(consentObj!.ad_personalization).toBe("granted");

      // keploy_dnt is NEVER set and ad cookies remain untouched.
      const cookies = await page.evaluate(() => document.cookie);
      expect(cookies).not.toContain("keploy_dnt=");
      expect(cookies).toContain("_fbp=fb.1.dntkeep");
      expect(cookies).toContain("_fbc=fb.1.dntclick");
      expect(cookies).toContain("_gcl_aw=GCL.dntkeep");
      expect(cookies).toContain("_ga=GA1.1.dntkeep");

      // Preferences modal shows NO privacy-signal lock notice and Marketing switch stays ON + enabled.
      await page.getByTestId("cookie-banner-manage").click();
      await expect(page.getByTestId("cookie-marketing-signal-notice")).toHaveCount(0);
      await expect(page.getByTestId("cookie-toggle-marketing")).toHaveAttribute("aria-checked", "true");
      await expect(page.getByTestId("cookie-toggle-marketing")).toBeEnabled();
      await page.getByRole("button", { name: "Close" }).click();
      await page.getByTestId("cookie-banner-ok").click();

      // Submitting newsletter form emits marketingConsent: true, gpc: false, and omits dnt.
      const form = page.locator("form", { has: page.getByPlaceholder("Full Name") }).first();
      await form.scrollIntoViewIfNeeded();
      await form.getByPlaceholder("Full Name").fill("DNT Ignored Tester");
      await form.getByPlaceholder("Email").fill("dnt-ignored@keploy.io");
      await form.getByPlaceholder("Company Name").fill("Keploy");
      await form.locator('button[type="submit"]').click();

      await expect.poll(() => leadRequests.length, { timeout: 10_000 }).toBeGreaterThan(0);
      expect(leadRequests[0].marketingConsent).toBe(true);
      expect(leadRequests[0].consentSource).toBe("default");
      expect(leadRequests[0].gpc).toBe(false);
      expect("dnt" in leadRequests[0]).toBe(false);
    } finally {
      await dntContext.close();
    }
  });

  test("footer DNSS link (T8): preserves pre-existing a0 refusal bit (v1:a0m1f1 -> v1:a0m0f1), blocks marketing, and never fabricates grants", async ({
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
      const guard = await attachTrackerGuard(page, baseURL!);
      const consentPosts: unknown[] = [];

      await page.route("**/consent-choice", async (route: Route) => {
        consentPosts.push(route.request().postDataJSON());
        await route.fulfill({ status: 404, body: "standalone" });
      });

      // Seed v1:a0m1f1 (analytics refused, marketing allowed) + ad & GA cookies.
      await context.addCookies([
        { name: "keploy_consent_choice", value: "v1:a0m1f1", url: baseURL! },
        { name: "_fbp", value: "fb.1.dnss", url: baseURL! },
        { name: "_ga", value: "GA1.1.dnss", url: baseURL! },
      ]);

      await page.goto("", { waitUntil: "load" });
      await expect(page.getByTestId("footer-cookie-settings")).toBeVisible();
      const dnssBtn = page.getByTestId("footer-do-not-sell-share");
      await dnssBtn.scrollIntoViewIfNeeded();
      await expect(dnssBtn).toHaveText("Do Not Sell or Share My Personal Information");

      guard.recorded.length = 0;
      await Promise.all([page.waitForEvent("load"), dnssBtn.click()]);

      // POST carried pre-existing a0 refusal without fabricating functional: true.
      expect(consentPosts.length).toBeGreaterThanOrEqual(1);
      expect(consentPosts[0]).toEqual({ analytics: false, marketing: false });
      for (const body of consentPosts) {
        expect(body).toEqual({ analytics: false, marketing: false });
      }
      const afterDnss = await page.evaluate(() => ({
        cookies: document.cookie,
        localConsent: window.localStorage.getItem("cookieConsent"),
      }));
      expect(afterDnss.cookies).toContain("keploy_consent_choice=v1:a0m0f1");
      expect(afterDnss.cookies).toContain("keploy_do_not_sell_share=1");
      expect(afterDnss.cookies).not.toContain("_fbp=");
      expect(afterDnss.cookies).not.toContain("_ga=");
      expect(afterDnss.localConsent).toBeNull();

      await interactAndScroll(page);
      await page.waitForTimeout(4500);
      const loadedCategories = new Set(guard.recorded.map((r) => r.category));
      expect(loadedCategories.has("analytics"), "a0 refusal must remain preserved").toBe(false);
      expect(loadedCategories.has("marketing"), "marketing must be blocked after DNSS").toBe(false);
    } finally {
      await context.close();
    }

    // Empty device + DNSS: writes v1:a-m0f-, expires _fbp, preserves _ga, and never fabricates grants.
    const emptyCtx = await (browser as Browser).newContext({
      ...devices["Desktop Chrome"],
      baseURL,
      extraHTTPHeaders: { "x-vercel-ip-country": "US" },
    });
    try {
      const page = await emptyCtx.newPage();
      const guard = await attachTrackerGuard(page, baseURL!);
      const emptyDnssPosts: unknown[] = [];

      await page.route("**/consent-choice", async (route: Route) => {
        emptyDnssPosts.push(route.request().postDataJSON());
        await route.fulfill({ status: 404, body: "standalone" });
      });

      await emptyCtx.addCookies([
        { name: "_fbp", value: "fb.1.empty", url: baseURL! },
        { name: "_ga", value: "GA1.1.keep", url: baseURL! },
      ]);

      await page.goto("", { waitUntil: "load" });
      const dnssBtn = page.getByTestId("footer-do-not-sell-share");
      await dnssBtn.scrollIntoViewIfNeeded();

      guard.recorded.length = 0;
      await Promise.all([page.waitForEvent("load"), dnssBtn.click()]);

      expect(emptyDnssPosts.length).toBeGreaterThanOrEqual(1);
      expect(emptyDnssPosts[0]).toEqual({ marketing: false });
      for (const body of emptyDnssPosts) {
        expect(body).toEqual({ marketing: false });
      }
      const afterEmptyDnss = await page.evaluate(() => ({
        cookies: document.cookie,
        localConsent: window.localStorage.getItem("cookieConsent"),
      }));
      expect(afterEmptyDnss.cookies).toContain("keploy_consent_choice=v1:a-m0f-");
      expect(afterEmptyDnss.cookies).toContain("keploy_do_not_sell_share=1");
      expect(afterEmptyDnss.cookies).not.toContain("_fbp=");
      expect(afterEmptyDnss.cookies).toContain("_ga=GA1.1.keep");
      expect(afterEmptyDnss.localConsent).toBeNull();

      await interactAndScroll(page);
      await expect
        .poll(() => new Set(guard.recorded.map((r) => r.name)).has("google-analytics"), {
          timeout: 15_000,
          message: "GA4 analytics should remain active after marketing-only DNSS",
        })
        .toBe(true);
      await page.waitForTimeout(3000);
      const loadedCategories = new Set(guard.recorded.map((r) => r.category));
      expect(loadedCategories.has("marketing"), "marketing must be blocked after empty-device DNSS").toBe(false);
    } finally {
      await emptyCtx.close();
    }
  });

  test("legacy refusals & once-only mirror (T5): 400d refusal stays OFF and mirrors once, legacy custom fails closed", async ({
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
      const guard = await attachTrackerGuard(page, baseURL!);
      const mirrorPosts: unknown[] = [];

      await page.route("**/consent-choice", async (route: Route) => {
        mirrorPosts.push(route.request().postDataJSON());
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          headers: {
            "Set-Cookie": "keploy_consent_choice=v1:a0m0f0; Path=/; Max-Age=31536000; SameSite=Lax",
          },
          body: JSON.stringify({ forward: "none" }),
        });
      });

      // 400-day-old refusal in localStorage must NOT TTL-expire.
      await page.addInitScript(() => {
        const oldDate = new Date(Date.now() - 400 * 24 * 60 * 60 * 1000).toISOString();
        if (!window.localStorage.getItem("cookieConsent")) {
          window.localStorage.setItem(
            "cookieConsent",
            JSON.stringify({
              version: 1,
              necessary: true,
              analytics: false,
              marketing: false,
              functional: false,
              updatedAt: oldDate,
            })
          );
        }
      });

      await page.goto("", { waitUntil: "load" });
      await expect.poll(() => mirrorPosts.length, { timeout: 10_000 }).toBe(1);
      expect(mirrorPosts[0]).toEqual({ analytics: false, marketing: false, functional: false });
      expect(await page.evaluate(() => document.cookie)).toContain("keploy_consent_choice=v1:a0m0f0");

      await interactAndScroll(page);
      await page.waitForTimeout(3500);
      expect(guard.recorded, "400d-old refusal must stay OFF in opt_out mode").toEqual([]);

      // Reload: cookie now matches local refusal -> 0 mirror POSTs!
      mirrorPosts.length = 0;
      await page.reload({ waitUntil: "load" });
      await page.waitForTimeout(1500);
      expect(mirrorPosts, "mirror POST must not repeat once cookie matches").toEqual([]);
    } finally {
      await context.close();
    }

    // Separate context for legacy "custom" string -> fails closed & shows banner.
    const customCtx = await (browser as Browser).newContext({
      ...devices["Desktop Chrome"],
      baseURL,
      extraHTTPHeaders: { "x-vercel-ip-country": "US" },
    });
    try {
      const page = await customCtx.newPage();
      const guard = await attachTrackerGuard(page, baseURL!);
      await page.addInitScript(() => {
        window.localStorage.setItem("cookieConsent", "custom");
      });

      await page.goto("", { waitUntil: "load" });
      await expect(page.getByTestId("cookie-banner")).toBeVisible();
      await interactAndScroll(page);
      await page.waitForTimeout(4500);
      expect(guard.recorded, 'legacy "custom" must fail closed with zero trackers').toEqual([]);
    } finally {
      await customCtx.close();
    }
  });

  test("F3 refusal forward retry: forward: failed persists pending flag, next load re-POSTs merged refusal, forward: ok clears flag, subsequent load does not re-POST", async ({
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
      await attachTrackerGuard(page, baseURL!);
      const postBodies: unknown[] = [];
      let pendingFlagBeforeRetry: string | null = null;

      await page.route("**/consent-choice", async (route: Route) => {
        const idx = postBodies.length;
        const body = route.request().postDataJSON();
        if (idx === 0) {
          postBodies.push(body);
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            headers: {
              "Set-Cookie": "keploy_consent_choice=v1:a0m0f1; Path=/; Max-Age=31536000; SameSite=Lax",
            },
            body: JSON.stringify({ forward: "failed" }),
          });
          return;
        }
        pendingFlagBeforeRetry = await page.evaluate(() =>
          window.localStorage.getItem("keploy_consent_forward_pending_v1")
        );
        postBodies.push(body);
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          headers: {
            "Set-Cookie": "keploy_consent_choice=v1:a0m0f1; Path=/; Max-Age=31536000; SameSite=Lax",
          },
          body: JSON.stringify({ forward: "ok" }),
        });
      });

      // Seed v1:a0m1f1 so DNSS merges a0 + m0 without fabricating functional: true.
      await context.addCookies([
        { name: "keploy_consent_choice", value: "v1:a0m1f1", url: baseURL! },
      ]);

      await page.goto("", { waitUntil: "load" });
      const dnssBtn = page.getByTestId("footer-do-not-sell-share");
      await dnssBtn.scrollIntoViewIfNeeded();

      // Click DNSS: POST #1 returns { forward: "failed" } -> sets pending flag -> reloads page ->
      // on reloaded mount, POST #2 automatically retries merged refusal -> returns { forward: "ok" } -> clears flag!
      await Promise.all([page.waitForEvent("load"), dnssBtn.click()]);

      await expect.poll(() => postBodies.length, { timeout: 10_000 }).toBe(2);
      expect(pendingFlagBeforeRetry).toBe("1");
      expect(postBodies).toEqual([
        { analytics: false, marketing: false },
        { analytics: false, marketing: false },
      ]);
      await expect
        .poll(() =>
          page.evaluate(() => window.localStorage.getItem("keploy_consent_forward_pending_v1"))
        )
        .toBeNull();

      // Subsequent reload must NOT re-POST once flag is cleared.
      await page.reload({ waitUntil: "load" });
      await page.waitForTimeout(1500);
      expect(postBodies.length, "subsequent load after forward: ok must not re-POST").toBe(2);
    } finally {
      await context.close();
    }
  });

  test("CloudFront-proxied /blog (x-amz-cf-id): default NONE sets opt_out with tracking ON, overwrites quoted cookies, and respects Sec-GPC", async ({
    browser,
    baseURL,
  }) => {
    // 1. First hit via CloudFront without secret (even with DE header):
    // middleware sets keploy_consent_mode=opt_out, opt-out notice banner shows, trackers load.
    const firstHitCtx = await (browser as Browser).newContext({
      ...devices["Desktop Chrome"],
      baseURL,
      locale: "de-DE",
      timezoneId: "Europe/Berlin",
      extraHTTPHeaders: {
        "x-amz-cf-id": "cf-e2e-probe",
        "x-vercel-ip-country": "DE",
      },
    });
    try {
      const page = await firstHitCtx.newPage();
      const guard = await attachTrackerGuard(page, baseURL!);

      const res = await page.goto("", { waitUntil: "load" });
      expect(res?.headers()["cache-control"]).toBe("private, no-store, no-cache, must-revalidate");
      await expect(page.getByTestId("cookie-banner")).toBeVisible();
      await expect(page.getByTestId("cookie-banner-opt-out")).toHaveText("Opt out");
      await expect(page.getByTestId("cookie-banner-manage")).toHaveText("Manage");
      await expect(page.getByTestId("cookie-banner-ok")).toHaveText("OK");

      const cookieStr = await page.evaluate(() => document.cookie);
      expect(cookieStr).toContain("keploy_consent_mode=opt_out");
      expect(cookieStr).not.toContain("keploy_consent_mode=opt_in");

      await interactAndScroll(page);
      await expect
        .poll(
          () => {
            const names = new Set(guard.recorded.map((r) => r.name));
            return {
              ga: names.has("google-analytics"),
              clarity: names.has("clarity"),
              telemetry: names.has("keploy-telemetry"),
              uiCapture: names.has("keploy-ui-capture"),
              linkedin: names.has("linkedin"),
              apollo: names.has("apollo"),
              rrm: names.has("reader-manager"),
            };
          },
          { timeout: 20_000, message: "CloudFront first hit under default NONE must load all blog trackers" }
        )
        .toEqual({
          ga: true,
          clarity: true,
          telemetry: true,
          uiCapture: true,
          linkedin: true,
          apollo: true,
          rrm: true,
        });
      expect(guard.unmapped, "zero unmapped external requests on CloudFront first hit").toEqual([]);
    } finally {
      await firstHitCtx.close();
    }

    // 2. Returning hit carrying keploy_consent_mode=opt_out + x-amz-cf-id:
    // emits zero Set-Cookie for keploy_consent_mode and keeps opt-out notice.
    const returningCtx = await (browser as Browser).newContext({
      ...devices["Desktop Chrome"],
      baseURL,
      extraHTTPHeaders: {
        "x-amz-cf-id": "cf-e2e-probe",
        "x-vercel-ip-country": "DE",
      },
    });
    try {
      await returningCtx.addCookies([
        { name: "keploy_consent_mode", value: "opt_out", url: baseURL! },
      ]);
      const page = await returningCtx.newPage();
      await attachTrackerGuard(page, baseURL!);

      const res = await page.goto("", { waitUntil: "load" });
      const setCookies = (await res!.headersArray())
        .filter((h) => h.name.toLowerCase() === "set-cookie")
        .map((h) => h.value);
      expect(
        setCookies.filter((v) => v.includes("keploy_consent_mode")),
        "returning hit with matching opt_out must not emit Set-Cookie"
      ).toEqual([]);

      const cookieStr = await page.evaluate(() => document.cookie);
      expect(cookieStr).toContain("keploy_consent_mode=opt_out");
      expect(cookieStr).not.toContain("keploy_consent_mode=opt_in");

      await expect(page.getByTestId("cookie-banner")).toBeVisible();
      await expect(page.getByTestId("cookie-banner-opt-out")).toHaveText("Opt out");
      await expect(page.getByTestId("cookie-banner-manage")).toHaveText("Manage");
      await expect(page.getByTestId("cookie-banner-ok")).toHaveText("OK");
    } finally {
      await returningCtx.close();
    }

    // 3. Quoted keploy_consent_mode cookie via CloudFront is overwritten cleanly with no-store,
    // and Sec-GPC: 1 mirrors to keploy_sec_gpc=1 and suppresses marketing pixels + UI capture.
    const gpcCfCtx = await (browser as Browser).newContext({
      ...devices["Desktop Chrome"],
      baseURL,
      extraHTTPHeaders: {
        "x-amz-cf-id": "cf-e2e-gpc",
        "x-vercel-ip-country": "DE",
        "sec-gpc": "1",
      },
    });
    try {
      await gpcCfCtx.addCookies([
        { name: "keploy_consent_mode", value: '"opt_out"', url: baseURL! },
      ]);
      const page = await gpcCfCtx.newPage();
      const guard = await attachTrackerGuard(page, baseURL!);

      const res = await page.goto("", { waitUntil: "load" });
      expect(res?.headers()["cache-control"]).toBe("private, no-store, no-cache, must-revalidate");

      const cookieStr = await page.evaluate(() => document.cookie);
      expect(cookieStr).toContain("keploy_consent_mode=opt_out");
      expect(cookieStr).not.toContain('keploy_consent_mode="opt_out"');
      expect(cookieStr).toContain("keploy_sec_gpc=1");

      await interactAndScroll(page);
      await expect
        .poll(() => new Set(guard.recorded.map((r) => r.name)).has("google-analytics"), {
          timeout: 15_000,
          message: "GA4 should still load under Sec-GPC",
        })
        .toBe(true);
      await page.waitForTimeout(3000);
      const names = new Set(guard.recorded.map((r) => r.name));
      expect(names.has("linkedin"), "LinkedIn must be blocked under HTTP Sec-GPC: 1").toBe(false);
      expect(names.has("apollo"), "Apollo must be blocked under HTTP Sec-GPC: 1").toBe(false);
      expect(names.has("keploy-ui-capture"), "KeployUICapture must be blocked under HTTP Sec-GPC: 1").toBe(false);
    } finally {
      await gpcCfCtx.close();
    }
  });
});
