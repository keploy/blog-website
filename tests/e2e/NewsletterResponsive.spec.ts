import { test, expect, Page } from '@playwright/test';
import { openPost } from '../support/openLink';

const NEWSLETTER_HEADING = 'To get the latest blogs and updates straight to your inbox.';

async function openTallBlogPost(page: Page, baseURL: string | undefined) {
  const targetUrl = baseURL
    ? `${baseURL}/technology`
    : 'http://localhost:3000/blog/technology';
  await page.goto(targetUrl);
  await page.waitForLoadState('domcontentloaded');
  await openPost(page, page.locator('a[href*="/technology/"]').first());
  await page.waitForSelector('#post-body-check');

  // Dismiss only the actual cookie banner (never the footer "Cookie settings" button).
  const bannerDismiss = page
    .locator('[data-testid="cookie-banner-ok"], [data-testid="cookie-banner-accept-all"]')
    .first();
  if (await bannerDismiss.isVisible().catch(() => false)) {
    await bannerDismiss.click().catch(() => {});
  }

  // Real blog posts are several screens tall; stretch the mock post body so
  // sticky sidebar behaviour on mid-article scroll matches production articles.
  await page.evaluate(() => {
    const body = document.querySelector('#post-body-check') as HTMLElement | null;
    if (body) body.style.minHeight = '4800px';
  });

  // BlogSidebar is loaded with dynamic(..., { ssr: false }); wait explicitly
  // until the visible newsletter heading has hydrated before scrolling/measuring.
  await page
    .locator(`p:has-text("${NEWSLETTER_HEADING}"):visible`)
    .first()
    .waitFor({ state: 'visible', timeout: 15000 });

  // Wait one animation frame for ResizeObserver to publish --sidebar-h on desktop.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

// Scroll well into the middle of the stretched article so desktop sticky
// positioning is actively engaged. Computed from #post-body-check (non-sticky)
// so repeated calls after viewport resizes remain idempotent.
async function scrollPastStickyEngagement(page: Page) {
  await page.evaluate(() => {
    const body = document.querySelector('#post-body-check') as HTMLElement | null;
    const bodyDocTop = body ? body.getBoundingClientRect().top + window.scrollY : 800;
    window.scrollTo(0, Math.round(bodyDocTop + 2000));
  });
  await page.waitForTimeout(250);
}

// The desktop sidebar is sticky below the header and scrolls internally when
// its content (Share, Most Popular, ad, newsletter) is taller than the
// viewport. Bring the newsletter into view before measuring it.
async function scrollSidebarToNewsletter(page: Page) {
  await page.evaluate(() => {
    const aside = document.querySelector('[data-testid="desktop-sidebar-aside"]') as HTMLElement | null;
    if (aside) aside.scrollTop = aside.scrollHeight;
  });
  await page.waitForTimeout(100);
}

type Rect = { top: number; bottom: number; left: number; right: number; width: number; height: number };

async function measureNewsletterForm(page: Page) {
  return page.evaluate((headingText) => {
    const isHit = (el: Element | null): boolean => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      if (cx < 0 || cy < 0 || cx > window.innerWidth || cy > window.innerHeight) return false;
      const hit = document.elementFromPoint(cx, cy);
      return Boolean(hit && (hit === el || el.contains(hit)));
    };

    const paragraphs = Array.from(document.querySelectorAll('p')).filter(
      (p) => (p.textContent || '').includes(headingText)
    );
    const visibleP = paragraphs.find((p) => {
      const r = p.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(p).visibility !== 'hidden';
    });
    if (!visibleP) return null;

    const card = (visibleP.closest('[data-testid^="newsletter-card-"]') ||
      visibleP.closest('div.shadow-md')) as HTMLElement | null;
    if (!card) return null;

    const sidebar = (card.closest('[data-testid^="blog-sidebar-"]') ||
      card.closest('aside')) as HTMLElement | null;

    // Nearest vertically scrollable ancestor (e.g. newsletter wrapper on ultra-short viewports).
    // The desktop aside scrolls the whole sidebar by design; that is not the
    // newsletter's own inner scroll, so skip it.
    let scrollContainer: HTMLElement | null = null;
    for (let el = card.parentElement; el && el !== document.body; el = el.parentElement) {
      if (el.getAttribute('data-testid') === 'desktop-sidebar-aside') continue;
      const cs = getComputedStyle(el);
      if ((cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.scrollHeight > el.clientHeight) {
        scrollContainer = el;
        break;
      }
    }

    const header = document.querySelector('header');
    const headerBottom = header ? header.getBoundingClientRect().bottom : 0;
    const headingRect = visibleP.getBoundingClientRect().toJSON() as Rect;
    const cardRect = card.getBoundingClientRect().toJSON() as Rect;
    const btn = card.querySelector('button[type="submit"]') as HTMLElement | null;
    const btnRect = btn ? (btn.getBoundingClientRect().toJSON() as Rect) : null;
    const inputs = Array.from(card.querySelectorAll('input:not([aria-hidden="true"])')).map((inp) => {
      const htmlInp = inp as HTMLInputElement;
      const cs = getComputedStyle(htmlInp);
      return {
        id: htmlInp.id,
        name: htmlInp.name,
        autoComplete: htmlInp.getAttribute('autocomplete') || '',
        placeholder: htmlInp.getAttribute('placeholder') || '',
        labelCount: htmlInp.labels ? htmlInp.labels.length : 0,
        fontSizePx: parseFloat(cs.fontSize),
        rect: htmlInp.getBoundingClientRect().toJSON() as Rect,
        hit: isHit(htmlInp),
      };
    });
    const consent = card.querySelector('span') as HTMLElement | null;
    const consentRect = consent ? (consent.getBoundingClientRect().toJSON() as Rect) : null;

    const shareHeading = sidebar
      ? (Array.from(sidebar.querySelectorAll('h3')).find((h) => (h.textContent || '').trim() === 'Share') || null)
      : null;
    const adCta = sidebar ? (sidebar.querySelector('a[data-banner-id]') as HTMLElement | null) : null;

    const horizOverflow = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);

    return {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      headerBottom,
      horizOverflow,
      headingRect,
      headingHit: isHit(visibleP),
      cardRect,
      btnRect,
      btnHit: isHit(btn),
      inputs,
      consentRect,
      shareRect: shareHeading ? (shareHeading.getBoundingClientRect().toJSON() as Rect) : null,
      shareHit: isHit(shareHeading),
      adCtaRect: adCta ? (adCta.getBoundingClientRect().toJSON() as Rect) : null,
      adCtaHit: isHit(adCta),
      hasInnerScroll: Boolean(scrollContainer),
      scrollContainerRect: scrollContainer ? (scrollContainer.getBoundingClientRect().toJSON() as Rect) : null,
      scrollContainerMaxScroll: scrollContainer ? scrollContainer.scrollHeight - scrollContainer.clientHeight : 0,
    };
  }, NEWSLETTER_HEADING);
}

test.describe('Newsletter form responsive visibility', () => {
  test('tall desktop 1920x1080 mid-article keeps Share, Ad CTA pinned and the newsletter reachable and hit-testable', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await openTallBlogPost(page, baseURL);
    await scrollPastStickyEngagement(page);

    // Share + the ad CTA sit at the top of the sidebar: check them before
    // scrolling the sidebar's own scroll area down to the newsletter.
    const pinned = await measureNewsletterForm(page);
    expect(pinned, 'visible newsletter card must exist').not.toBeNull();
    expect(pinned!.horizOverflow).toBeLessThanOrEqual(1);
    expect(pinned!.headerBottom).toBeGreaterThan(0);

    // Regression guard: Share + "Try for Free!" CTA must remain pinned on tall screens.
    expect(pinned!.shareRect, 'Share heading must exist').not.toBeNull();
    expect(pinned!.shareRect!.top).toBeGreaterThanOrEqual(pinned!.headerBottom);
    expect(pinned!.shareRect!.bottom).toBeLessThanOrEqual(1080);
    expect(pinned!.shareHit).toBe(true);

    expect(pinned!.adCtaRect, 'Ad CTA must exist').not.toBeNull();
    expect(pinned!.adCtaRect!.top).toBeGreaterThanOrEqual(pinned!.headerBottom);
    expect(pinned!.adCtaRect!.bottom).toBeLessThanOrEqual(1080);
    expect(pinned!.adCtaHit).toBe(true);

    // Full newsletter form reachable and hit-testable inside the sidebar.
    await scrollSidebarToNewsletter(page);
    const m = await measureNewsletterForm(page);
    expect(m, 'visible newsletter card must exist').not.toBeNull();
    expect(m!.cardRect.top).toBeGreaterThanOrEqual(m!.headerBottom);
    expect(m!.cardRect.bottom).toBeLessThanOrEqual(1080);
    expect(m!.headingHit).toBe(true);
    expect(m!.btnRect!.bottom).toBeLessThanOrEqual(1080);
    expect(m!.btnHit).toBe(true);
    expect(m!.consentRect!.bottom).toBeLessThanOrEqual(1080);
    for (const inp of m!.inputs) {
      expect(inp.hit, `input "${inp.placeholder}" hit-test`).toBe(true);
    }
  });

  for (const vp of [
    { name: 'MacBook 1470x800', width: 1470, height: 800, expectAdCta: true },
    { name: 'MacBook 1440x780', width: 1440, height: 780, expectAdCta: true },
    { name: 'MacBook Pro 1512x860', width: 1512, height: 860, expectAdCta: true },
    { name: 'Laptop 1366x768', width: 1366, height: 768, expectAdCta: true },
    { name: 'Laptop 1280x800', width: 1280, height: 800, expectAdCta: true },
    { name: 'Laptop 1280x720', width: 1280, height: 720, expectAdCta: true },
  ]) {
    test(`fully visible, hit-testable, and usable mid-article at ${vp.name}`, async ({ page, baseURL }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await openTallBlogPost(page, baseURL);
      await scrollPastStickyEngagement(page);
      await scrollSidebarToNewsletter(page);

      const m = await measureNewsletterForm(page);
      expect(m, 'visible newsletter card must exist').not.toBeNull();
      expect(m!.horizOverflow).toBeLessThanOrEqual(1);
      expect(m!.headerBottom).toBeGreaterThan(0);
      expect(m!.cardRect.top).toBeGreaterThanOrEqual(m!.headerBottom);
      expect(m!.cardRect.bottom).toBeLessThanOrEqual(vp.height);
      expect(m!.cardRect.left).toBeGreaterThanOrEqual(0);
      expect(m!.cardRect.right).toBeLessThanOrEqual(vp.width);
      expect(m!.headingRect.top).toBeGreaterThanOrEqual(m!.headerBottom);
      expect(m!.headingHit).toBe(true);
      expect(m!.inputs.length).toBe(3);
      for (const inp of m!.inputs) {
        expect(inp.rect.top, `input "${inp.placeholder}" top`).toBeGreaterThanOrEqual(m!.headerBottom);
        expect(inp.rect.bottom, `input "${inp.placeholder}" bottom`).toBeLessThanOrEqual(vp.height);
        expect(inp.hit, `input "${inp.placeholder}" hit-test`).toBe(true);
      }
      expect(m!.btnRect!.top).toBeGreaterThanOrEqual(m!.headerBottom);
      expect(m!.btnRect!.bottom).toBeLessThanOrEqual(vp.height);
      expect(m!.btnHit).toBe(true);
      expect(m!.consentRect!.bottom).toBeLessThanOrEqual(vp.height);

      if (vp.expectAdCta) {
        expect(m!.adCtaRect, 'Ad CTA stays visible on bottom-anchored sidebar').not.toBeNull();
        expect(m!.adCtaRect!.top).toBeGreaterThanOrEqual(m!.headerBottom);
        expect(m!.adCtaRect!.bottom).toBeLessThanOrEqual(vp.height);
        expect(m!.adCtaHit).toBe(true);
      }

      // Verify controls are genuinely interactive without scroll gymnastics.
      const form = page.locator('form:has(button:has-text("Subscribe")):visible').first();
      await form.getByPlaceholder('Full Name').fill('Ada Lovelace');
      await form.getByPlaceholder('Email').fill('ada@example.com');
      await form.getByPlaceholder('Company Name').fill('Analytical Engines');
      await expect(form.getByRole('button', { name: 'Subscribe' })).toBeEnabled();
    });
  }

  test('stays accessible at 1440x600, scrolls cleanly at 1440x420, and respects --announcement-h', async ({
    page,
    baseURL,
  }) => {
    // 1440x600: full card stays below fixed header and inside viewport.
    await page.setViewportSize({ width: 1440, height: 600 });
    await openTallBlogPost(page, baseURL);
    await scrollPastStickyEngagement(page);
    await scrollSidebarToNewsletter(page);

    const m600 = await measureNewsletterForm(page);
    expect(m600).not.toBeNull();
    expect(m600!.horizOverflow).toBeLessThanOrEqual(1);
    expect(m600!.headerBottom).toBeGreaterThan(0);
    expect(m600!.headingRect.top).toBeGreaterThanOrEqual(m600!.headerBottom);
    expect(m600!.headingHit).toBe(true);
    expect(m600!.hasInnerScroll).toBe(false);
    expect(m600!.cardRect.top).toBeGreaterThanOrEqual(m600!.headerBottom);
    expect(m600!.cardRect.bottom).toBeLessThanOrEqual(600);
    expect(m600!.btnRect!.bottom).toBeLessThanOrEqual(600);
    expect(m600!.btnHit).toBe(true);
    expect(m600!.consentRect!.bottom).toBeLessThanOrEqual(600);

    // 1440x420 with 44px announcement bar active: header moves down by 44px;
    // newsletter wrapper must stay below the shifted header and scroll internally
    // so Subscribe button and full card bottom (reCAPTCHA attribution) are reachable.
    await page.setViewportSize({ width: 1440, height: 420 });
    await page.evaluate(() => {
      document.documentElement.style.setProperty('--announcement-h', '44px');
    });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await scrollPastStickyEngagement(page);
    await scrollSidebarToNewsletter(page);

    const m420Before = await measureNewsletterForm(page);
    expect(m420Before).not.toBeNull();
    expect(m420Before!.headerBottom).toBeGreaterThanOrEqual(100);
    expect(m420Before!.hasInnerScroll).toBe(true);
    expect(m420Before!.scrollContainerRect!.top).toBeGreaterThanOrEqual(m420Before!.headerBottom);
    expect(m420Before!.scrollContainerRect!.bottom).toBeLessThanOrEqual(420);
    expect(m420Before!.scrollContainerMaxScroll).toBeGreaterThan(0);

    await page.evaluate(() => {
      const wrapper = document.querySelector('[data-testid="sidebar-newsletter-desktop"]') as HTMLElement | null;
      if (wrapper) wrapper.scrollTop = wrapper.scrollHeight;
    });
    await page.waitForTimeout(100);

    const m420After = await measureNewsletterForm(page);
    expect(m420After!.btnRect!.top).toBeGreaterThanOrEqual(m420After!.headerBottom);
    expect(m420After!.btnRect!.bottom).toBeLessThanOrEqual(420);
    expect(m420After!.btnHit).toBe(true);
    expect(m420After!.consentRect!.bottom).toBeLessThanOrEqual(420);
    expect(m420After!.cardRect.bottom).toBeLessThanOrEqual(420);

    // 1920x1080 (tall screen where top-anchor branch of min() wins): both the
    // right sticky <aside> and the left sticky desktop TOC must shift down by
    // --announcement-h so neither clips beneath the shifted fixed header.
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.evaluate(() => {
      document.documentElement.style.setProperty('--announcement-h', '0px');
    });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await scrollPastStickyEngagement(page);
    // Back to the top of the sidebar for the Share-vs-header checks.
    await page.evaluate(() => {
      const aside = document.querySelector('[data-testid="desktop-sidebar-aside"]') as HTMLElement | null;
      if (aside) aside.scrollTop = 0;
    });

    const tall0 = await page.evaluate(() => {
      const aside = document.querySelector('[data-testid="desktop-sidebar-aside"]');
      const toc = document.querySelector('[data-testid="desktop-toc"]');
      const header = document.querySelector('header');
      return {
        asideTop: aside ? aside.getBoundingClientRect().top : null,
        tocTop: toc ? toc.getBoundingClientRect().top : null,
        headerBottom: header ? header.getBoundingClientRect().bottom : 0,
      };
    });
    expect(tall0.asideTop, 'desktop-sidebar-aside must exist at 1920x1080').not.toBeNull();
    expect(tall0.tocTop, 'desktop-toc must exist at 1920x1080').not.toBeNull();

    await page.evaluate(() => {
      document.documentElement.style.setProperty('--announcement-h', '44px');
    });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await scrollPastStickyEngagement(page);

    const tall44 = await page.evaluate(() => {
      const aside = document.querySelector('[data-testid="desktop-sidebar-aside"]');
      const toc = document.querySelector('[data-testid="desktop-toc"]');
      const header = document.querySelector('header');
      return {
        asideTop: aside ? aside.getBoundingClientRect().top : null,
        tocTop: toc ? toc.getBoundingClientRect().top : null,
        headerBottom: header ? header.getBoundingClientRect().bottom : 0,
      };
    });
    expect(tall44.headerBottom).toBeGreaterThanOrEqual(tall0.headerBottom + 40);
    expect(tall44.asideTop!).toBeGreaterThanOrEqual(tall0.asideTop! + 40);
    expect(tall44.asideTop!).toBeGreaterThanOrEqual(tall44.headerBottom);
    expect(tall44.tocTop!).toBeGreaterThanOrEqual(tall0.tocTop! + 40);
    expect(tall44.tocTop!).toBeGreaterThanOrEqual(tall44.headerBottom);
    const m1920Ann = await measureNewsletterForm(page);
    expect(m1920Ann).not.toBeNull();
    expect(m1920Ann!.shareRect!.top).toBeGreaterThanOrEqual(tall44.headerBottom);
    expect(m1920Ann!.shareHit).toBe(true);
  });

  for (const vp of [
    { name: 'Tablet 768x1024', width: 768, height: 1024 },
    { name: 'Tablet sm 640x720', width: 640, height: 720 },
    { name: 'Mobile 390x844', width: 390, height: 844 },
    { name: 'Mobile small 375x667', width: 375, height: 667 },
  ]) {
    test(`centered, hit-testable, touch-sized (>=44px, >=16px font), and base width at ${vp.name}`, async ({
      page,
      baseURL,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await openTallBlogPost(page, baseURL);

      await page.evaluate((headingText) => {
        const p = Array.from(document.querySelectorAll('p')).find((el) => {
          const r = el.getBoundingClientRect();
          return (el.textContent || '').includes(headingText) && r.width > 0 && r.height > 0;
        });
        const card = (p?.closest('[data-testid^="newsletter-card-"]') ||
          p?.closest('div.shadow-md')) as HTMLElement | null;
        if (card) card.scrollIntoView({ block: 'center', behavior: 'auto' });
      }, NEWSLETTER_HEADING);
      await page.waitForTimeout(200);

      const m = await measureNewsletterForm(page);
      expect(m).not.toBeNull();
      expect(m!.horizOverflow).toBeLessThanOrEqual(1);
      // Preserves base 260px sidebar width on mobile/tablet (no unintended ad expansion).
      expect(m!.cardRect.width).toBeLessThanOrEqual(264);
      expect(m!.cardRect.top).toBeGreaterThanOrEqual(m!.headerBottom);
      expect(m!.cardRect.bottom).toBeLessThanOrEqual(vp.height);
      expect(m!.cardRect.left).toBeGreaterThanOrEqual(0);
      expect(m!.cardRect.right).toBeLessThanOrEqual(vp.width);
      expect(m!.headingHit).toBe(true);
      expect(m!.inputs.length).toBe(3);
      for (const inp of m!.inputs) {
        expect(inp.rect.top, `input "${inp.placeholder}" top`).toBeGreaterThanOrEqual(m!.headerBottom);
        expect(inp.rect.bottom, `input "${inp.placeholder}" bottom`).toBeLessThanOrEqual(vp.height);
        expect(inp.rect.height, `input "${inp.placeholder}" touch height`).toBeGreaterThanOrEqual(44);
        expect(inp.fontSizePx, `input "${inp.placeholder}" iOS no-zoom font-size`).toBeGreaterThanOrEqual(16);
        expect(inp.hit, `input "${inp.placeholder}" hit-test`).toBe(true);
      }
      expect(m!.btnRect!.height).toBeGreaterThanOrEqual(44);
      expect(m!.btnRect!.bottom).toBeLessThanOrEqual(vp.height);
      expect(m!.btnHit).toBe(true);
      expect(m!.consentRect!.bottom).toBeLessThanOrEqual(vp.height);

      const leftGap = m!.cardRect.left;
      const rightGap = vp.width - m!.cardRect.right;
      expect(Math.abs(leftGap - rightGap)).toBeLessThanOrEqual(4);
    });
  }

  test('large touch tablet (1366x1024, coarse pointer) keeps >=44px touch targets and >=16px font', async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 1366, height: 1024 },
      hasTouch: true,
    });
    const page = await context.newPage();
    try {
      await openTallBlogPost(page, baseURL);
      await scrollPastStickyEngagement(page);
      await scrollSidebarToNewsletter(page);

      const m = await measureNewsletterForm(page);
      expect(m, 'visible newsletter card must exist').not.toBeNull();
      expect(m!.horizOverflow).toBeLessThanOrEqual(1);
      expect(m!.cardRect.top).toBeGreaterThanOrEqual(m!.headerBottom);
      expect(m!.cardRect.bottom).toBeLessThanOrEqual(1024);
      expect(m!.headingHit).toBe(true);
      expect(m!.inputs.length).toBe(3);
      for (const inp of m!.inputs) {
        expect(inp.rect.height, `touch input "${inp.placeholder}" height`).toBeGreaterThanOrEqual(44);
        expect(inp.fontSizePx, `touch input "${inp.placeholder}" font-size`).toBeGreaterThanOrEqual(16);
        expect(inp.hit, `touch input "${inp.placeholder}" hit-test`).toBe(true);
      }
      expect(m!.btnRect!.height, 'touch Subscribe button height').toBeGreaterThanOrEqual(44);
      expect(m!.btnHit).toBe(true);
    } finally {
      await context.close();
    }
  });

  for (const vp of [
    { name: '1280x800 (2-col)', width: 1280, height: 800, expectMobileToc: true, expectCentered: false },
    { name: '1366x768 (2-col)', width: 1366, height: 768, expectMobileToc: true, expectCentered: false },
    { name: '1439x900 (2-col upper edge)', width: 1439, height: 900, expectMobileToc: true, expectCentered: false },
    { name: '1470x800 (3-col)', width: 1470, height: 800, expectMobileToc: false, expectCentered: true },
  ]) {
    test(`PostHeader, mobile-toc, and PostBody left edges align at ${vp.name}`, async ({ page, baseURL }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await openTallBlogPost(page, baseURL);

      const geom = await page.evaluate(() => {
        const h1 = document.querySelector('h1');
        const postContent = document.querySelector('#post-body-check');
        const firstP = postContent?.querySelector('.post-content-wrapper p, p');
        const mobileToc = document.querySelector('[data-testid="mobile-toc"]') as HTMLElement | null;
        const mobileTocCol = mobileToc?.querySelector('.max-w-\\[780px\\]') as HTMLElement | null;
        const mobileTocHidden = !mobileToc || getComputedStyle(mobileToc).display === 'none';
        return {
          vw: window.innerWidth,
          h1Left: h1 ? h1.getBoundingClientRect().left : null,
          h1Right: h1 ? h1.getBoundingClientRect().right : null,
          postContentLeft: postContent ? postContent.getBoundingClientRect().left : null,
          postContentRight: postContent ? postContent.getBoundingClientRect().right : null,
          firstPLeft: firstP ? firstP.getBoundingClientRect().left : null,
          mobileTocHidden,
          mobileTocColLeft: mobileTocCol ? mobileTocCol.getBoundingClientRect().left : null,
        };
      });

      expect(geom.h1Left, 'article h1 must exist').not.toBeNull();
      expect(geom.firstPLeft, 'first article paragraph must exist').not.toBeNull();
      expect(geom.postContentLeft, '#post-body-check must exist').not.toBeNull();
      expect(Math.abs(geom.h1Left! - geom.firstPLeft!)).toBeLessThanOrEqual(1);

      if (vp.expectMobileToc) {
        expect(geom.mobileTocHidden).toBe(false);
        expect(geom.mobileTocColLeft, 'mobile-toc column must exist').not.toBeNull();
        expect(Math.abs(geom.mobileTocColLeft! - geom.postContentLeft!)).toBeLessThanOrEqual(1);
      } else {
        expect(geom.mobileTocHidden).toBe(true);
      }

      if (vp.expectCentered) {
        const leftGap = geom.postContentLeft!;
        const rightGap = geom.vw - geom.postContentRight!;
        expect(Math.abs(leftGap - rightGap)).toBeLessThanOrEqual(2);
      }
    });
  }

  test('form accessibility labels, autocomplete attributes, and unique DOM test IDs', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 1470, height: 800 });
    await openTallBlogPost(page, baseURL);

    // Every sidebar/newsletter data-testid must be unique in the DOM.
    for (const id of [
      'desktop-sidebar-aside',
      'blog-sidebar-desktop',
      'blog-sidebar-inline',
      'sidebar-newsletter-desktop',
      'sidebar-newsletter-inline',
      'newsletter-card-desktop',
      'newsletter-card-inline',
    ]) {
      await expect(page.getByTestId(id)).toHaveCount(1);
    }

    const m = await measureNewsletterForm(page);
    expect(m).not.toBeNull();
    expect(m!.inputs.map((i) => [i.name, i.autoComplete, i.labelCount])).toEqual([
      ['name', 'name', 1],
      ['email', 'email', 1],
      ['organization', 'organization', 1],
    ]);

    // Ensure desktop and inline input IDs do not collide in the document.
    const allIds = await page.evaluate(() =>
      Array.from(document.querySelectorAll('form input[id]')).map((el) => el.id)
    );
    expect(new Set(allIds).size).toBe(allIds.length);
  });
});
