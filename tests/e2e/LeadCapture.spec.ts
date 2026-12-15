import { test, expect, Route } from '@playwright/test';
import { openPost } from '../support/openLink';

/**
 * Newsletter signup (POST /public/newsletter) + lead capture (POST /blog-mql)
 * with invisible reCAPTCHA Enterprise tokens and sidebar layout verification.
 * The Google loader is stubbed so tests are deterministic and offline.
 */
test.describe('Newsletter signup, lead capture, and sidebar layout', () => {
  // The sidebar renders twice (desktop ≥1440px + mobile fallback); use a wide
  // viewport so the desktop sidebar instance is visible.
  test.use({ viewport: { width: 1440, height: 900 } });

  let newsletterRequests: Array<{
    url: string;
    headers: Record<string, string>;
    body: Record<string, unknown>;
  }>;
  let legacyQueryHits: number;
  let leadRequests: Array<Record<string, unknown>>;
  let notifyRequests: Array<Record<string, unknown>>;

  test.beforeEach(async ({ page, baseURL }) => {
    newsletterRequests = [];
    legacyQueryHits = 0;
    leadRequests = [];
    notifyRequests = [];

    await page.route('https://www.google.com/recaptcha/enterprise.js*', (route: Route) =>
      route.fulfill({ status: 200, contentType: 'application/javascript', body: '/* stubbed loader */' })
    );

    await page.addInitScript(() => {
      let seq = 0;
      (window as any).grecaptcha = {
        enterprise: {
          ready: (cb: () => void) => cb(),
          execute: async (_siteKey: string, opts?: { action?: string }) => {
            seq += 1;
            return `e2e-stub-token-${opts?.action || 'unknown'}-${seq}`;
          },
        },
      };
    });

    await page.route('**/public/newsletter', async (route: Route) => {
      newsletterRequests.push({
        url: route.request().url(),
        headers: route.request().headers(),
        body: route.request().postDataJSON(),
      });
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: '{"subscribed":true}',
      });
    });

    // Guard against regressions back to the credentialed GraphQL /query route.
    await page.route('**/query', async (route: Route) => {
      const url = route.request().url();
      if (url.endsWith('/query') || url.includes('/query?')) {
        legacyQueryHits += 1;
        await route.fulfill({
          status: 403,
          contentType: 'text/plain',
          body: 'Forbidden: cross-site request',
        });
        return;
      }
      await route.continue();
    });

    // No OPTIONS handling needed: Playwright's interception bypasses CORS
    // entirely for route.fulfill'd requests — the handler only ever sees POST.
    await page.route('**/blog-mql', async (route: Route) => {
      leadRequests.push(route.request().postDataJSON());
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: '{"success":true}',
      });
    });

    // Google Chat notification — stub it so the e2e run never hits the real
    // endpoint, and capture the payload for assertions.
    await page.route('**/blog-lead-notify', async (route: Route) => {
      notifyRequests.push(route.request().postDataJSON());
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: '{"ok":true,"delivered":true}',
      });
    });

    const targetUrl = baseURL
      ? `${baseURL}/technology`
      : 'http://localhost:3000/blog/technology';
    await page.goto(targetUrl);
    await page.waitForLoadState('domcontentloaded');

    await openPost(page, page.locator('a[href*="/technology/"]').first());
  });

  test('submitting posts JSON to /public/newsletter and /blog-mql with distinct reCAPTCHA tokens and renders thank-you', async ({ page }) => {
    const form = page.locator('form', { has: page.getByPlaceholder('Full Name') }).first();
    await form.scrollIntoViewIfNeeded();
    await expect(form).toBeVisible({ timeout: 15000 });

    await form.getByPlaceholder('Full Name').fill('E2E Tester');
    await form.getByPlaceholder('Email').fill('e2e@keploy.io');
    await form.getByPlaceholder('Company Name').fill('Keploy');
    await form.locator('button[type="submit"]').click();

    await expect
      .poll(() => newsletterRequests.length, { timeout: 10000, message: 'newsletter POST should fire' })
      .toBeGreaterThan(0);

    expect(legacyQueryHits).toBe(0);
    const newsletter = newsletterRequests[0];
    expect(newsletter.url).toContain('/public/newsletter');
    expect(newsletter.body.email).toBe('e2e@keploy.io');
    expect(newsletter.body.fullName).toBe('E2E Tester');
    expect(newsletter.body.company).toBe('Keploy');
    expect(newsletter.body.message).toBe('NEWSLETTER');
    expect(newsletter.body.company_website).toBe('');
    expect(String(newsletter.body.recaptchaToken)).toContain('subscribe_newsletter');

    await expect(page.getByText('Thank you for subscribing!').first()).toBeVisible({ timeout: 10000 });

    await expect
      .poll(() => leadRequests.length, { timeout: 10000, message: 'lead POST should fire' })
      .toBeGreaterThan(0);

    const lead = leadRequests[0];
    expect(lead.email).toBe('e2e@keploy.io');
    expect(lead.name).toBe('E2E Tester');
    expect(lead.company).toBe('Keploy');
    expect(lead.source).toBe('blog-newsletter');
    expect(lead.assetType).toBe('newsletter');
    expect(String(lead.recaptchaToken)).toContain('submit_lead');
    // Single-use Enterprise tokens must NEVER be reused across /public/newsletter and /blog-mql.
    expect(lead.recaptchaToken).not.toBe(newsletter.body.recaptchaToken);
    expect(String(lead.page)).toContain('/blog/');

    // The Google Chat notification fires alongside the blog-mql lead, carrying
    // the same submitter details.
    await expect
      .poll(() => notifyRequests.length, { timeout: 10000, message: 'notify POST should fire' })
      .toBeGreaterThan(0);

    const notify = notifyRequests[0];
    expect(notify.fullName).toBe('E2E Tester');
    expect(notify.email).toBe('e2e@keploy.io');
    expect(notify.companyName).toBe('Keploy');
    expect(notify.source).toBe('blog-newsletter');
    expect(String(notify.page)).toContain('/blog/');
  });

  test('desktop sidebar shows Full Name, Email, Company Name, and Subscribe simultaneously with no inner scroll', async ({ page }) => {
    const card = page.getByTestId('newsletter-card').first();
    await expect(card).toBeVisible({ timeout: 15000 });

    // Only the compact newsletter wrapper sticks at top-24 (96px); keeping the
    // whole <aside> sticky pushes Email/Company/Subscribe below the viewport
    // while reading mid-article.
    const stickyLayout = await card.evaluate((el) => {
      const aside = el.closest('aside') as HTMLElement | null;
      const wrapper = el.parentElement as HTMLElement | null;
      const asideStyle = aside ? window.getComputedStyle(aside) : null;
      const wrapperStyle = wrapper ? window.getComputedStyle(wrapper) : null;
      return {
        hasAside: Boolean(aside),
        asidePosition: asideStyle?.position ?? '',
        wrapperPosition: wrapperStyle?.position ?? '',
        wrapperTop: wrapperStyle?.top ?? '',
      };
    });
    expect(stickyLayout.hasAside).toBe(true);
    expect(stickyLayout.asidePosition).not.toBe('sticky');
    expect(stickyLayout.wrapperPosition).toBe('sticky');
    expect(stickyLayout.wrapperTop).toBe('96px');

    // Ensure the article column is tall enough that scrollY=2400 stays strictly
    // mid-article (matching real long-form blog posts) so <aside> does not
    // unstick at the bottom of the mock fixture.
    await page.evaluate(() => {
      const body = document.getElementById('post-body-check');
      if (body) body.style.minHeight = '4000px';
      window.scrollTo(0, 2400);
    });
    await expect
      .poll(() => page.evaluate(() => window.scrollY), { timeout: 5000 })
      .toBeGreaterThanOrEqual(2000);

    const cardBox = await card.boundingBox();
    expect(cardBox).not.toBeNull();
    expect(cardBox!.y).toBeGreaterThanOrEqual(80);
    expect(cardBox!.y).toBeLessThanOrEqual(120);

    const nameInput = card.getByPlaceholder('Full Name');
    const emailInput = card.getByPlaceholder('Email');
    const companyInput = card.getByPlaceholder('Company Name');
    const submitBtn = card.locator('button[type="submit"]');

    for (const loc of [nameInput, emailInput, companyInput, submitBtn]) {
      await expect(loc).toBeVisible();
    }

    const assertAllInViewport = async (expectedHeight: number) => {
      const boxes = await Promise.all([
        nameInput.boundingBox(),
        emailInput.boundingBox(),
        companyInput.boundingBox(),
        submitBtn.boundingBox(),
      ]);
      for (const box of boxes) {
        expect(box).not.toBeNull();
        expect(box!.y).toBeGreaterThanOrEqual(0);
        expect(box!.y + box!.height).toBeLessThanOrEqual(expectedHeight);
        expect(box!.width).toBeGreaterThan(150);
      }
    };

    const viewport = page.viewportSize()!;
    await assertAllInViewport(viewport.height);

    // Also verify shorter desktop viewports (1440x780) mid-article stay unclipped.
    await page.setViewportSize({ width: 1440, height: 780 });
    await page.evaluate(() => window.scrollTo(0, 2400));
    await assertAllInViewport(780);

    const scrollInfo = await card.evaluate((el) => {
      const innerCard = el.firstElementChild as HTMLElement | null;
      const formEl = el.querySelector('form') as HTMLElement | null;
      const check = (node: HTMLElement | null) => {
        if (!node) return { overflowY: 'visible', hasInnerScroll: false };
        const style = window.getComputedStyle(node);
        return {
          overflowY: style.overflowY,
          hasInnerScroll: node.scrollHeight > node.clientHeight + 1,
        };
      };
      return {
        wrapper: check(el as HTMLElement),
        innerCard: check(innerCard),
        form: check(formEl),
        pageOverflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
      };
    });
    expect(scrollInfo.wrapper.hasInnerScroll).toBe(false);
    expect(scrollInfo.innerCard.hasInnerScroll).toBe(false);
    expect(scrollInfo.form.hasInnerScroll).toBe(false);
    expect(scrollInfo.pageOverflowX).toBe(false);
    expect(['auto', 'scroll']).not.toContain(scrollInfo.innerCard.overflowY);
  });

  test('mobile viewport shows Full Name, Email, Company Name, and Subscribe with no inner scroll', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    // Under 1440px the second rendered BlogSidebar instance is the visible one.
    const card = page.getByTestId('newsletter-card').nth(1);
    await card.scrollIntoViewIfNeeded();
    await expect(card).toBeVisible({ timeout: 15000 });

    const nameInput = card.getByPlaceholder('Full Name');
    const emailInput = card.getByPlaceholder('Email');
    const companyInput = card.getByPlaceholder('Company Name');
    const submitBtn = card.locator('button[type="submit"]');

    for (const loc of [nameInput, emailInput, companyInput, submitBtn]) {
      await expect(loc).toBeVisible();
    }

    const viewport = page.viewportSize()!;
    const boxes = await Promise.all([
      nameInput.boundingBox(),
      emailInput.boundingBox(),
      companyInput.boundingBox(),
      submitBtn.boundingBox(),
    ]);
    for (const box of boxes) {
      expect(box).not.toBeNull();
      expect(box!.y).toBeGreaterThanOrEqual(0);
      expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height);
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width);
    }

    const hasInnerScroll = await card.evaluate((el) => {
      const innerCard = el.firstElementChild as HTMLElement | null;
      return Boolean(innerCard && innerCard.scrollHeight > innerCard.clientHeight + 1);
    });
    expect(hasInnerScroll).toBe(false);
  });

  test('surfaces specific error messages for 400, 429, 501, 503, and network errors with accessible alerts', async ({ page }) => {
    const scenarios: Array<{
      name: string;
      status?: number;
      body?: string;
      abort?: boolean;
      expected: RegExp;
    }> = [
      {
        name: '400 invalid_email',
        status: 400,
        body: '{"error":"invalid email address","code":"invalid_email"}',
        expected: /valid email address/i,
      },
      {
        name: '400 recaptcha_verification_failed',
        status: 400,
        body: '{"error":"reCAPTCHA verification failed","code":"recaptcha_verification_failed"}',
        expected: /security verification failed/i,
      },
      {
        name: '413 body_too_large',
        status: 413,
        body: '{"error":"request body too large","code":"body_too_large"}',
        expected: /too long|shorten/i,
      },
      {
        name: '400 recaptcha_token_missing',
        status: 400,
        body: '{"error":"token missing","code":"recaptcha_token_missing"}',
        expected: /could not load|script blocker/i,
      },
      {
        name: '429 rate_limited',
        status: 429,
        body: '{"error":"too many submissions","code":"rate_limited"}',
        expected: /too many attempts/i,
      },
      {
        name: '501 FEATURE_NOT_ENABLED',
        status: 501,
        body: '{"error":"not configured","code":"FEATURE_NOT_ENABLED"}',
        expected: /currently unavailable/i,
      },
      {
        name: '503 storage_error',
        status: 503,
        body: '{"error":"db down","code":"storage_error"}',
        expected: /temporarily unavailable/i,
      },
      {
        name: 'network failure',
        abort: true,
        expected: /could not reach the server/i,
      },
    ];

    const card = page.getByTestId('newsletter-card').first();
    await card.scrollIntoViewIfNeeded();
    await expect(card).toBeVisible({ timeout: 15000 });

    // Accessible labels, autocomplete, and required attributes are present.
    const nameInput = card.getByLabel('Full Name');
    const emailInput = card.getByLabel('Email');
    const companyInput = card.getByLabel('Company Name');
    await expect(nameInput).toHaveAttribute('autocomplete', 'name');
    await expect(emailInput).toHaveAttribute('autocomplete', 'email');
    await expect(companyInput).toHaveAttribute('autocomplete', 'organization');
    await expect(nameInput).toHaveAttribute('required', '');
    await expect(emailInput).toHaveAttribute('required', '');
    await expect(companyInput).toHaveAttribute('required', '');
    await expect(nameInput).toHaveAttribute('maxlength', '120');
    await expect(emailInput).toHaveAttribute('maxlength', '254');
    await expect(companyInput).toHaveAttribute('maxlength', '160');
    const privacyLink = card.locator('a[href="https://keploy.io/legal/privacy-policy"]');
    await expect(privacyLink).toBeVisible();
    const headlineText = (await card.getByTestId('newsletter-disclosure-headline').innerText()).trim();
    const footerText = (await card.getByTestId('newsletter-disclosure-footer').innerText()).replace(/\s+/g, ' ').trim();
    const privacyHref = await privacyLink.getAttribute('href');
    expect(`${headlineText} ${footerText} (${privacyHref})`).toBe(
      "To get the latest blogs and updates straight to your inbox. *We won't spam you — one email a month. Unsubscribe anytime. Privacy Policy (https://keploy.io/legal/privacy-policy)"
    );

    await nameInput.fill('Error Tester');
    await emailInput.fill('errors@keploy.io');
    await companyInput.fill('Keploy');

    for (const sc of scenarios) {
      await page.unroute('**/public/newsletter');
      await page.route('**/public/newsletter', (route: Route) => {
        if (sc.abort) {
          return route.abort('failed');
        }
        return route.fulfill({
          status: sc.status!,
          contentType: 'application/json',
          body: sc.body!,
        });
      });

      await card.locator('button[type="submit"]').click();
      const alert = card.locator('[role="alert"][aria-live="assertive"]');
      await expect(alert).toBeVisible({ timeout: 10000 });
      await expect(alert).toHaveText(sc.expected);
    }
  });

  test('awaits an in-flight reCAPTCHA script load instead of posting an empty token', async ({ page }) => {
    let releaseScript!: () => void;
    const scriptGate = new Promise<void>((resolve) => {
      releaseScript = resolve;
    });

    await page.addInitScript(() => {
      delete (window as any).grecaptcha;
    });
    await page.unroute('https://www.google.com/recaptcha/enterprise.js*');
    await page.route('https://www.google.com/recaptcha/enterprise.js*', async (route: Route) => {
      await scriptGate;
      await route.fulfill({
        status: 200,
        contentType: 'application/javascript',
        body: `
          (function () {
            var seq = 0;
            window.grecaptcha = {
              enterprise: {
                ready: function (cb) { cb(); },
                execute: function (_siteKey, opts) {
                  seq += 1;
                  return Promise.resolve('delayed-stub-token-' + ((opts && opts.action) || 'unknown') + '-' + seq);
                }
              }
            };
          })();
        `,
      });
    });

    await page.reload({ waitUntil: 'domcontentloaded' });

    const card = page.getByTestId('newsletter-card').first();
    await card.scrollIntoViewIfNeeded();
    await expect(card).toBeVisible({ timeout: 15000 });

    await card.getByLabel('Full Name').fill('Fast Submitter');
    await card.getByLabel('Email').fill('fast@keploy.io');
    await card.getByLabel('Company Name').fill('Keploy');
    // Submit while enterprise.js is still in flight — getToken() must await it
    // instead of immediately posting an empty token.
    await card.locator('button[type="submit"]').click();
    await page.waitForTimeout(200);
    expect(newsletterRequests.length).toBe(0);

    releaseScript();

    await expect
      .poll(() => newsletterRequests.length, { timeout: 10000, message: 'newsletter POST should fire after script loads' })
      .toBeGreaterThan(0);

    expect(String(newsletterRequests[0].body.recaptchaToken)).toContain('delayed-stub-token-subscribe_newsletter');
  });

  test('clears pending reCAPTCHA wait timers on SPA unmount without leaking intervals', async ({ page, baseURL }) => {
    await page.addInitScript(() => {
      delete (window as any).grecaptcha;
      const origSetInterval = window.setInterval.bind(window);
      const origClearInterval = window.clearInterval.bind(window);
      const origSetTimeout = window.setTimeout.bind(window);
      const origClearTimeout = window.clearTimeout.bind(window);
      const poll50 = new Set<number>();
      const wait3500 = new Set<number>();
      const state = { unmountedAt: 0, postUnmountTicks: 0 };
      (window as any).__recaptchaTimerProbe = {
        markUnmounted: () => {
          state.unmountedAt = Date.now();
          state.postUnmountTicks = 0;
        },
        snapshot: () => ({
          poll50Count: poll50.size,
          wait3500Count: wait3500.size,
          postUnmountTicks: state.postUnmountTicks,
        }),
      };
      (window as any).setInterval = (cb: TimerHandler, ms?: number, ...args: any[]) => {
        if (ms === 50 && typeof cb === 'function') {
          const id = origSetInterval(() => {
            if (state.unmountedAt > 0) state.postUnmountTicks += 1;
            cb(...args);
          }, ms);
          poll50.add(id);
          return id;
        }
        return origSetInterval(cb, ms, ...args);
      };
      (window as any).clearInterval = (id?: number) => {
        if (typeof id === 'number') poll50.delete(id);
        return origClearInterval(id);
      };
      (window as any).setTimeout = (cb: TimerHandler, ms?: number, ...args: any[]) => {
        if (ms === 3500 && typeof cb === 'function') {
          const id = origSetTimeout(() => {
            wait3500.delete(id);
            cb(...args);
          }, ms);
          wait3500.add(id);
          return id;
        }
        return origSetTimeout(cb, ms, ...args);
      };
      (window as any).clearTimeout = (id?: number) => {
        if (typeof id === 'number') wait3500.delete(id);
        return origClearTimeout(id);
      };
    });

    let releaseHungScript!: () => void;
    const hungScript = new Promise<void>((resolve) => {
      releaseHungScript = resolve;
    });
    await page.unroute('https://www.google.com/recaptcha/enterprise.js*');
    await page.route('https://www.google.com/recaptcha/enterprise.js*', async (route: Route) => {
      await hungScript;
      await route.abort().catch(() => {});
    });

    try {
      const targetUrl = baseURL
        ? `${baseURL}/technology`
        : 'http://localhost:3000/blog/technology';
      await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
      await openPost(page, page.locator('a[href*="/technology/"]').first());
      await page.evaluate(() => {
        (window as any).__spaWindowMarker = 'same-window';
      });

      const card = page.getByTestId('newsletter-card').first();
      await card.scrollIntoViewIfNeeded();
      await expect(card).toBeVisible({ timeout: 15000 });

      await card.getByLabel('Full Name').fill('SPA Unmount');
      await card.getByLabel('Email').fill('unmount@keploy.io');
      await card.getByLabel('Company Name').fill('Keploy');
      await card.locator('button[type="submit"]').click();

      await expect
        .poll(() => page.evaluate(() => (window as any).__recaptchaTimerProbe.snapshot().poll50Count), {
          timeout: 5000,
        })
        .toBeGreaterThan(0);

      // Client-side SPA back navigation unmounts SubscribeNewsletter without reloading window.
      await page.goBack({ waitUntil: 'commit' });
      await expect(page.getByTestId('newsletter-card')).toHaveCount(0, { timeout: 10000 });
      expect(await page.evaluate(() => (window as any).__spaWindowMarker)).toBe('same-window');

      await page.evaluate(() => (window as any).__recaptchaTimerProbe.markUnmounted());
      await page.waitForTimeout(250);

      const after = await page.evaluate(() => (window as any).__recaptchaTimerProbe.snapshot());
      expect(after.poll50Count).toBe(0);
      expect(after.wait3500Count).toBe(0);
      expect(after.postUnmountTicks).toBe(0);
    } finally {
      releaseHungScript();
    }
  });

  test('shows the reCAPTCHA attribution required for the hidden badge', async ({ page }) => {
    const attribution = page.getByText('Protected by reCAPTCHA').first();
    await attribution.scrollIntoViewIfNeeded();
    await expect(attribution).toBeVisible({ timeout: 15000 });
  });

  test('lead is still sent with an empty token when reCAPTCHA is unavailable (fail open)', async ({ page }) => {
    // Remove the stub and make the loader fail — the form must not block.
    await page.addInitScript(() => {
      delete (window as any).grecaptcha;
    });
    await page.route('https://www.google.com/recaptcha/enterprise.js*', (route: Route) => route.abort());
    await page.reload({ waitUntil: 'domcontentloaded' });

    const form = page.locator('form', { has: page.getByPlaceholder('Full Name') }).first();
    await form.scrollIntoViewIfNeeded();
    await expect(form).toBeVisible({ timeout: 15000 });

    await form.getByPlaceholder('Full Name').fill('Blocked User');
    await form.getByPlaceholder('Email').fill('blocked@keploy.io');
    await form.getByPlaceholder('Company Name').fill('Keploy');
    await form.locator('button[type="submit"]').click();

    await expect
      .poll(() => leadRequests.length, { timeout: 10000, message: 'fail-open lead POST should fire' })
      .toBeGreaterThan(0);
    expect(leadRequests[0].recaptchaToken).toBe('');
  });

  test('a failing Chat notification does not block the newsletter subscription (fail open)', async ({ page }) => {
    // Make the notify endpoint fail — the subscription lead must still go out.
    await page.route('**/blog-lead-notify', (route: Route) =>
      route.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false}' })
    );

    const form = page.locator('form', { has: page.getByPlaceholder('Full Name') }).first();
    await form.scrollIntoViewIfNeeded();
    await expect(form).toBeVisible({ timeout: 15000 });

    await form.getByPlaceholder('Full Name').fill('Notify Down');
    await form.getByPlaceholder('Email').fill('notify-down@keploy.io');
    await form.getByPlaceholder('Company Name').fill('Keploy');
    await form.locator('button[type="submit"]').click();

    // The blog-mql lead still fires despite the notify failure.
    await expect
      .poll(() => leadRequests.length, { timeout: 10000, message: 'lead POST should fire even when notify fails' })
      .toBeGreaterThan(0);
    expect(leadRequests[0].email).toBe('notify-down@keploy.io');
  });
});

test.describe('Newsletter real cross-origin CORS and console privacy', () => {
  test('posts cross-origin with no cookies, Content-Type-only headers, and zero PII in console', async ({ browser, baseURL }) => {
    const mockOrigin = 'http://localhost:4000';
    // Reset server-side capture log before starting.
    const resetRes = await fetch(`${mockOrigin}/public/newsletter/_received`, { method: 'DELETE' });
    expect(resetRes.status).toBe(204);

    // Use a fresh context with ZERO page.route registrations so Chromium runs
    // real CORS preflight + POST against http://localhost:4000/public/newsletter.
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await context.addCookies([
      { name: 'probe', value: 'secret-session-cookie', domain: 'localhost', path: '/' },
    ]);
    const page = await context.newPage();

    const consoleMessages: string[] = [];
    page.on('console', (msg) => {
      consoleMessages.push(msg.text());
    });

    await page.addInitScript(() => {
      let seq = 0;
      (window as any).grecaptcha = {
        enterprise: {
          ready: (cb: () => void) => cb(),
          execute: (_siteKey: string, opts?: { action?: string }) => {
            seq += 1;
            return Promise.resolve(`real-cors-token-${opts?.action || 'unknown'}-${seq}`);
          },
        },
      };
    });

    const canaryName = 'CorsCanary Person';
    const canaryEmail = 'corscanary.unique@keploy.io';
    const canaryCompany = 'CorsCanaryOrg';

    try {
      const targetUrl = baseURL ? `${baseURL}/technology` : 'http://localhost:3000/blog/technology';
      await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
      const firstPostLink = page.locator('a[href*="/technology/"]').first();
      await expect(firstPostLink).toBeVisible({ timeout: 15000 });
      await openPost(page, firstPostLink);

      const card = page.getByTestId('newsletter-card').first();
      await card.scrollIntoViewIfNeeded();
      await expect(card).toBeVisible({ timeout: 15000 });

      await card.getByLabel('Full Name').fill(canaryName);
      await card.getByLabel('Email').fill(canaryEmail);
      await card.getByLabel('Company Name').fill(canaryCompany);
      await card.locator('button[type="submit"]').click();

      // Thank-you state only renders if Chromium accepted the real cross-origin
      // CORS response (strict ACAO, no ACAC, Content-Type-only ACAH).
      await expect(card.getByText('Thank you for subscribing!')).toBeVisible({ timeout: 10000 });

      const receivedRes = await fetch(`${mockOrigin}/public/newsletter/_received`);
      const received = (await receivedRes.json()) as Array<{
        method: string;
        headers: Record<string, string | undefined>;
        hasCookie: boolean;
        body?: Record<string, unknown>;
      }>;

      const preflights = received.filter((r) => r.method === 'OPTIONS');
      const posts = received.filter((r) => r.method === 'POST');
      expect(preflights.length).toBeGreaterThanOrEqual(1);
      expect(posts.length).toBe(1);

      const preflightHeaders = (preflights[0].headers['access-control-request-headers'] || '')
        .split(',')
        .map((h) => h.trim().toLowerCase())
        .filter(Boolean);
      expect(preflightHeaders).toEqual(['content-type']);

      const postReq = posts[0];
      expect(postReq.hasCookie).toBe(false);
      expect(postReq.headers.cookie).toBeUndefined();
      expect((postReq.headers['content-type'] || '').toLowerCase()).toBe('application/json');
      expect(postReq.headers['x-requested-with']).toBeUndefined();
      expect(postReq.headers['authorization']).toBeUndefined();
      expect(postReq.body?.email).toBe(canaryEmail);

      const allConsole = consoleMessages.join('\n');
      expect(allConsole).not.toContain(canaryEmail);
      expect(allConsole).not.toContain(canaryName);
      expect(allConsole).not.toContain(canaryCompany);
    } finally {
      await context.close();
    }
  });
});
