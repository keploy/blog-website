import { test, expect, devices, type Browser, type Page } from "@playwright/test";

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
    "Google Analytics (G-TLL6DW2H6N on main/tool pages; G-GYS09X6KHS on blog pages)",
    "Microsoft Clarity",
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
  const policyLink = dialog.locator('a[href="https://keploy.io/legal/cookie-policy"]');
  await expect(policyLink).toBeVisible();
  await expect(policyLink).toHaveAttribute("href", "https://keploy.io/legal/cookie-policy");
}

test.describe("blog-website cookie consent gating", () => {
  test("unknown location (no geo or upstream header): fails closed to opt_in with zero trackers", async ({
    browser,
    baseURL,
  }) => {
    const context = await (browser as Browser).newContext({
      ...devices["Desktop Chrome"],
      baseURL,
    });
    try {
      const page = await context.newPage();
      const guard = await attachTrackerGuard(page, baseURL!);

      await page.goto("", { waitUntil: "load" });
      await expect(page.getByTestId("cookie-banner")).toBeVisible();
      const cookieStr = await page.evaluate(() => document.cookie);
      expect(cookieStr).toContain("keploy_consent_mode=opt_in");
      expect(cookieStr).not.toContain("keploy_consent_mode=opt_out");

      await interactAndScroll(page);
      await page.waitForTimeout(5500);
      expect(guard.recorded, "zero tracker requests when geo header is absent").toEqual([]);
      expect(guard.unmapped, "zero unmapped external requests when geo header is absent").toEqual([]);
    } finally {
      await context.close();
    }
  });
  test("EU header (DE): pre-consent and Reject All load zero trackers even after scrolling", async ({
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

      await page.goto("", { waitUntil: "load" });
      await expect(page.getByTestId("cookie-banner")).toBeVisible();
      const cookieStr = await page.evaluate(() => document.cookie);
      expect(cookieStr).toContain("keploy_consent_mode=opt_in");

      await interactAndScroll(page);
      await page.waitForTimeout(5500);
      expect(guard.recorded, "zero tracker requests before DE consent").toEqual([]);
      expect(guard.unmapped, "zero unmapped external requests before DE consent").toEqual([]);

      await page.getByRole("button", { name: "Reject All" }).click();
      await expect(page.getByTestId("cookie-banner")).toHaveCount(0);

      guard.recorded.length = 0;
      guard.unmapped.length = 0;
      await page.reload({ waitUntil: "load" });
      await interactAndScroll(page);
      await page.waitForTimeout(5500);

      expect(guard.recorded, "zero tracker requests after Reject All + scroll").toEqual([]);
      expect(guard.unmapped, "zero unmapped requests after Reject All + scroll").toEqual([]);
    } finally {
      await context.close();
    }
  });

  test("EU header (DE): Accept All loads all categories, and footer Cookie settings -> Reject All withdraws", async ({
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

      await page.goto("", { waitUntil: "load" });
      await expect(page.getByTestId("cookie-banner")).toBeVisible();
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
      await page.waitForTimeout(5500);
      expect(guard.recorded, "zero tracker requests after footer withdrawal").toEqual([]);
      expect(guard.unmapped, "zero unmapped requests after footer withdrawal").toEqual([]);
    } finally {
      await context.close();
    }
  });

  test("blog post page (DE): pre-consent and Reject All load zero trackers, category grant is scoped, and footer Cookie settings withdraws", async ({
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

      await page.goto(postUrl, { waitUntil: "load" });
      await expect(page.getByTestId("post-content")).toBeVisible();
      await expect(page.getByTestId("cookie-banner")).toBeVisible();
      const cookieStr = await page.evaluate(() => document.cookie);
      expect(cookieStr).toContain("keploy_consent_mode=opt_in");

      await interactAndScroll(page);
      await page.waitForTimeout(5500);
      expect(guard.recorded, "zero tracker requests on post page before DE consent").toEqual([]);
      expect(guard.unmapped, "zero unmapped requests on post page before DE consent").toEqual([]);

      await page.getByRole("button", { name: "Reject All" }).click();
      await expect(page.getByTestId("cookie-banner")).toHaveCount(0);

      guard.recorded.length = 0;
      guard.unmapped.length = 0;
      await page.reload({ waitUntil: "load" });
      await expect(page.getByTestId("post-content")).toBeVisible();
      await interactAndScroll(page);
      await page.waitForTimeout(5500);
      expect(guard.recorded, "zero tracker requests on post page after Reject All").toEqual([]);
      expect(guard.unmapped, "zero unmapped requests on post page after Reject All").toEqual([]);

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
      await page.waitForTimeout(5500);
      expect(guard.recorded, "zero tracker requests on post page after withdrawal").toEqual([]);
      expect(guard.unmapped, "zero unmapped requests on post page after withdrawal").toEqual([]);
    } finally {
      await context.close();
    }
  });

  test("proxy-hop upstream opt_in header prevents US geo downgrade on /blog", async ({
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
      const guard = await attachTrackerGuard(page, baseURL!);

      await page.goto("", { waitUntil: "load" });
      await expect(page.getByTestId("cookie-banner")).toBeVisible();
      const cookieStr = await page.evaluate(() => document.cookie);
      expect(cookieStr).toContain("keploy_consent_mode=opt_in");

      await interactAndScroll(page);
      await page.waitForTimeout(5500);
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
      const page = await context.newPage();
      const guard = await attachTrackerGuard(page, baseURL!);

      // Initial DE document response carrying upstream opt_in sets keploy_consent_mode=opt_in.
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
});
