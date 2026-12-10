import { test, expect } from '@playwright/test';

const buildFixtureUrl = (slug: string, baseURL?: string) =>
  baseURL
    ? `${baseURL.replace(/\/$/, '')}/community/${slug}`
    : `http://localhost:3000/blog/community/${slug}`;

function stripNextData(html: string): string {
  return html.replace(/<script\s+id="__NEXT_DATA__"[^>]*>[\s\S]*?<\/script>/i, '');
}

function parseRgbChannels(cssColor: string): [number, number, number] {
  const match = cssColor.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (!match) {
    throw new Error(`Unexpected CSS rgb color: ${cssColor}`);
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function wcagContrastRatio(rgbA: string, rgbB: string): number {
  const lum = (rgb: string) => {
    const [r, g, b] = parseRgbChannels(rgb).map((c) => {
      const s = c / 255;
      return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const l1 = lum(rgbA);
  const l2 = lum(rgbB);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

test.describe('Post Body Third-Party Embed Sanitization', () => {
  test('SSR HTML renders zero raw embeds, rewrites YouTube/CodePen, and serves hardened CSP headers', async ({ request, baseURL }) => {
    const res = await request.get(buildFixtureUrl('embed-consent-e2e-fixture', baseURL));
    expect(res.status()).toBe(200);

    const csp = res.headers()['content-security-policy'] || '';
    expect(csp).toMatch(/(?:^|;\s*)object-src\s+'none'(?:\s*;|$)/i);
    const frameSrcMatch = csp.match(/(?:^|;\s*)frame-src\s+([^;]+)/i);
    expect(frameSrcMatch).not.toBeNull();
    const frameSrcTokens = frameSrcMatch![1].trim().split(/\s+/);
    expect(frameSrcTokens).toContain('https://www.youtube-nocookie.com');
    expect(frameSrcTokens).not.toContain('https://www.youtube.com');
    expect(frameSrcTokens).not.toContain('https://youtube.com');
    expect(frameSrcTokens).not.toContain('https://*.youtube.com');

    const html = await res.text();
    const renderedHtml = stripNextData(html);

    expect(html).not.toMatch(/<(?:iframe|object|embed)\b/i);
    expect(renderedHtml).not.toMatch(/<(?:iframe|object|embed)\b/i);
    expect(renderedHtml).toContain('data-keploy-yt-embed="PUgwmeYPKR4"');
    expect(renderedHtml).toContain('data-keploy-yt-start="15"');
    expect(renderedHtml).toContain('https://www.youtube.com/watch?v=PUgwmeYPKR4');
    expect(renderedHtml).toContain('https://codepen.io/keploy/embed/demo-pen');
    expect(renderedHtml).not.toMatch(/javascript:/i);
  });

  test('loads zero YouTube/CodePen requests on initial render, meets Play button contrast, and moves focus to youtube-nocookie iframe on activation', async ({ page, baseURL }) => {
    const thirdPartyEmbedRequests: string[] = [];
    const youtubeCookieDomainRequests: string[] = [];

    await page.route('**/*', async (route) => {
      const url = route.request().url();
      if (
        /^https?:\/\/([^/]*\.)?(youtube\.com|youtu\.be|ytimg\.com|googlevideo\.com|codepen\.io)\//i.test(
          url,
        )
      ) {
        thirdPartyEmbedRequests.push(url);
        if (/youtube\.com|youtu\.be/i.test(url)) {
          youtubeCookieDomainRequests.push(url);
        }
        await route.abort();
        return;
      }
      if (/^https?:\/\/www\.youtube-nocookie\.com\//i.test(url)) {
        thirdPartyEmbedRequests.push(url);
        await route.fulfill({
          status: 200,
          contentType: 'text/html',
          body: '<!doctype html><html><body>stub nocookie player</body></html>',
        });
        return;
      }
      await route.continue();
    });

    await page.goto(buildFixtureUrl('embed-consent-e2e-fixture', baseURL), {
      waitUntil: 'domcontentloaded',
    });

    const postContent = page.getByTestId('post-content');
    await expect(postContent).toBeVisible({ timeout: 15000 });

    // Zero raw embeds in initial DOM and zero third-party embed network calls
    await expect(postContent.locator('iframe, object, embed')).toHaveCount(0);
    expect(thirdPartyEmbedRequests).toEqual([]);

    // YouTube placeholder card has Play video button with WCAG AA contrast >= 4.5:1
    const playButton = postContent.locator('button[data-keploy-yt-embed="PUgwmeYPKR4"]');
    await expect(playButton).toBeVisible();
    await expect(playButton).toContainText('Play video');

    const playColors = await playButton.evaluate((el) => {
      const cs = window.getComputedStyle(el);
      return { color: cs.color, backgroundColor: cs.backgroundColor };
    });
    expect(wcagContrastRatio(playColors.color, playColors.backgroundColor)).toBeGreaterThanOrEqual(4.5);

    const watchLink = postContent.locator('a.keploy-yt-embed-link');
    await expect(watchLink).toBeVisible();
    await expect(watchLink).toHaveAttribute('href', 'https://www.youtube.com/watch?v=PUgwmeYPKR4');
    await expect(watchLink).toHaveAttribute('target', '_blank');
    await expect(watchLink).toHaveAttribute('rel', /noopener/);
    await expect(watchLink).toHaveAttribute('rel', /noreferrer/);

    // CodePen iframe became a safe external link
    const codepenLink = postContent.locator('a.keploy-embed-fallback-link');
    await expect(codepenLink).toBeVisible();
    await expect(codepenLink).toHaveAttribute('href', 'https://codepen.io/keploy/embed/demo-pen');
    await expect(codepenLink).toHaveAttribute('target', '_blank');
    await expect(codepenLink).toHaveAttribute('rel', /noopener/);
    await expect(codepenLink).toHaveAttribute('rel', /noreferrer/);

    // Existing post-body functionality (headings + code block copy button) remains intact
    await expect(postContent.locator('h2', { hasText: 'Video Walkthrough' })).toBeVisible();
    await expect(page.getByTestId('code-block').first()).toBeVisible();
    await expect(page.getByTestId('copy-button').first()).toBeVisible();

    // Activating "Play video" via keyboard mounts a youtube-nocookie.com iframe
    // and moves keyboard focus directly onto the newly mounted iframe
    await playButton.focus();
    await page.keyboard.press('Enter');

    const mountedFrame = postContent.locator('[data-keploy-yt-card="PUgwmeYPKR4"] iframe');
    await expect(mountedFrame).toHaveCount(1);
    await expect(mountedFrame).toHaveAttribute(
      'src',
      'https://www.youtube-nocookie.com/embed/PUgwmeYPKR4?autoplay=1&rel=0&start=15',
    );
    const activeIsMountedFrame = await page.evaluate(() => {
      const frame = document.querySelector('[data-keploy-yt-card="PUgwmeYPKR4"] iframe');
      return frame !== null && document.activeElement === frame;
    });
    expect(activeIsMountedFrame).toBe(true);

    await expect
      .poll(() =>
        thirdPartyEmbedRequests.some((url) =>
          url.startsWith(
            'https://www.youtube-nocookie.com/embed/PUgwmeYPKR4?autoplay=1&rel=0&start=15',
          ),
        ),
      )
      .toBe(true);
    expect(youtubeCookieDomainRequests).toEqual([]);
  });

  test('rewrites <object> and <embed> elements with zero raw plugin tags or requests on load', async ({
    browser,
    request,
    baseURL,
  }) => {
    const url = buildFixtureUrl('embed-object-embed-fixture', baseURL);
    const res = await request.get(url);
    expect(res.status()).toBe(200);
    const renderedHtml = stripNextData(await res.text());
    expect(renderedHtml).not.toMatch(/<(?:iframe|object|embed)\b/i);
    expect(renderedHtml).not.toMatch(/javascript:/i);

    for (const javaScriptEnabled of [true, false]) {
      const context = await browser.newContext({ javaScriptEnabled });
      const embedRequests: string[] = [];
      await context.route('**/*', async (route) => {
        const reqUrl = route.request().url();
        if (
          /^https?:\/\/([^/]*\.)?(youtube\.com|youtu\.be|ytimg\.com|googlevideo\.com|codepen\.io)\//i.test(
            reqUrl,
          )
        ) {
          embedRequests.push(reqUrl);
          await route.abort();
          return;
        }
        await route.continue();
      });

      const page = await context.newPage();
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      const postContent = page.getByTestId('post-content');
      await expect(postContent).toBeVisible({ timeout: 15000 });
      await expect(postContent.locator('iframe, object, embed')).toHaveCount(0);
      await expect(postContent.locator('button[data-keploy-yt-embed="PUgwmeYPKR4"]')).toHaveCount(1);
      await expect(
        postContent.locator('a.keploy-embed-fallback-link[href="https://codepen.io/keploy/embed/demo-pen"]'),
      ).toHaveCount(1);
      expect(embedRequests).toEqual([]);
      await context.close();
    }
  });

  test('blocks leading <col> and <pre>-split comment, textarea, and attribute embed bypasses in SSR, JS-on, and JS-off Chromium', async ({
    browser,
    request,
    baseURL,
  }) => {
    const slugs = [
      'embed-col-leading-fixture',
      'embed-split-comment-fixture',
      'embed-split-textarea-fixture',
      'embed-split-attr-fixture',
    ];

    for (const slug of slugs) {
      const url = buildFixtureUrl(slug, baseURL);
      const res = await request.get(url);
      expect(res.status(), `${slug} SSR status`).toBe(200);
      const renderedHtml = stripNextData(await res.text());
      expect(renderedHtml, `${slug} SSR must contain zero raw embed tags`).not.toMatch(
        /<(?:iframe|object|embed)\b/i,
      );

      for (const javaScriptEnabled of [true, false]) {
        const context = await browser.newContext({ javaScriptEnabled });
        const embedRequests: string[] = [];
        await context.route('**/*', async (route) => {
          const reqUrl = route.request().url();
          if (
            /^https?:\/\/([^/]*\.)?(youtube\.com|youtu\.be|ytimg\.com|googlevideo\.com)\//i.test(
              reqUrl,
            )
          ) {
            embedRequests.push(reqUrl);
            await route.abort();
            return;
          }
          await route.continue();
        });

        const page = await context.newPage();
        await page.goto(url, { waitUntil: 'domcontentloaded' });
        const postContent = page.getByTestId('post-content');
        await expect(postContent).toBeVisible({ timeout: 15000 });
        await expect(
          postContent.locator('iframe, object, embed'),
          `${slug} (js=${javaScriptEnabled}) DOM must have 0 raw embeds`,
        ).toHaveCount(0);
        expect(
          embedRequests,
          `${slug} (js=${javaScriptEnabled}) must make 0 YouTube requests`,
        ).toEqual([]);
        await context.close();
      }
    }
  });

  test('blocks <select>, SSR rawtext post-processor, and cross-sink embed bypasses on built server across SSR, JS-on, and JS-off', async ({
    browser,
    request,
    baseURL,
  }) => {
    const slugs = [
      'embed-select-fixture',
      'embed-rawtext-ssr-fixture',
      'embed-cross-sink-fixture',
    ];

    for (const slug of slugs) {
      const url = buildFixtureUrl(slug, baseURL);
      const res = await request.get(url);
      expect(res.status(), `${slug} SSR status`).toBe(200);
      const renderedHtml = stripNextData(await res.text());
      expect(renderedHtml, `${slug} SSR HTML must contain zero raw embed tags`).not.toMatch(
        /<(?:iframe|object|embed)\b/i,
      );

      for (const javaScriptEnabled of [true, false]) {
        const context = await browser.newContext({ javaScriptEnabled });
        const embedRequests: string[] = [];
        await context.route('**/*', async (route) => {
          const reqUrl = route.request().url();
          if (
            /^https?:\/\/([^/]*\.)?(youtube\.com|youtube-nocookie\.com|youtu\.be|ytimg\.com|googlevideo\.com)\//i.test(
              reqUrl,
            )
          ) {
            embedRequests.push(reqUrl);
            await route.abort();
            return;
          }
          await route.continue();
        });

        const page = await context.newPage();
        await page.goto(url, { waitUntil: 'domcontentloaded' });
        await expect(page.getByTestId('post-content')).toBeVisible({ timeout: 15000 });
        await expect(
          page.locator('iframe, object, embed'),
          `${slug} (js=${javaScriptEnabled}) document must have 0 raw embeds`,
        ).toHaveCount(0);
        expect(
          embedRequests,
          `${slug} (js=${javaScriptEnabled}) must make 0 YouTube/nocookie requests`,
        ).toEqual([]);
        await context.close();
      }
    }
  });

  test('sanitizes embeds in author bio, card title, and excerpt HTML sinks on built server', async ({
    browser,
    request,
    baseURL,
  }) => {
    const authorUrl = baseURL
      ? `${baseURL.replace(/\/$/, '')}/authors/embed-sink-author`
      : 'http://localhost:3000/blog/authors/embed-sink-author';

    const res = await request.get(authorUrl);
    expect(res.status()).toBe(200);
    const renderedHtml = stripNextData(await res.text());
    expect(renderedHtml).not.toMatch(/<(?:iframe|object|embed)\b/i);

    const context = await browser.newContext({ javaScriptEnabled: true });
    const embedRequests: string[] = [];
    await context.route('**/*', async (route) => {
      const reqUrl = route.request().url();
      if (
        /^https?:\/\/([^/]*\.)?(youtube\.com|youtube-nocookie\.com|youtu\.be|ytimg\.com|googlevideo\.com)\//i.test(
          reqUrl,
        )
      ) {
        embedRequests.push(reqUrl);
        await route.abort();
        return;
      }
      await route.continue();
    });

    const page = await context.newPage();
    await page.goto(authorUrl, { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('post-card').first()).toBeVisible({ timeout: 15000 });
    await expect(page.locator('iframe, object, embed')).toHaveCount(0);
    expect(embedRequests).toEqual([]);
    await context.close();
  });

  test('blocks stray-< plus orphan end-tag iframe/object/embed recombinations after Critters optimizeCss in direct load and JS-off', async ({
    browser,
    request,
    baseURL,
  }) => {
    const slugs = [
      'embed-stray-lt-paragraph-fixture',
      'embed-stray-lt-rawtext-fixture',
      'embed-stray-lt-plugins-fixture',
    ];

    for (const slug of slugs) {
      const url = buildFixtureUrl(slug, baseURL);
      const res = await request.get(url);
      expect(res.status(), `${slug} SSR status`).toBe(200);
      const rawHtml = await res.text();
      const renderedHtml = stripNextData(rawHtml);

      // Confirm Critters optimizeCss ran on the built server and emitted zero raw embed tags
      expect(rawHtml, `${slug} built HTML must include inlined critical style`).toMatch(/<style[\s>]/i);
      expect(renderedHtml, `${slug} SSR HTML must contain zero raw embed tags`).not.toMatch(
        /<\/?(?:iframe|object|embed)\b/i,
      );

      for (const javaScriptEnabled of [true, false]) {
        const context = await browser.newContext({ javaScriptEnabled });
        const embedRequests: string[] = [];
        await context.route('**/*', async (route) => {
          const reqUrl = route.request().url();
          if (
            /^https?:\/\/([^/]*\.)?(youtube\.com|youtube-nocookie\.com|youtu\.be|ytimg\.com|googlevideo\.com)\//i.test(
              reqUrl,
            )
          ) {
            embedRequests.push(reqUrl);
            await route.abort();
            return;
          }
          await route.continue();
        });

        const page = await context.newPage();
        await page.goto(url, { waitUntil: 'domcontentloaded' });
        await expect(page.getByTestId('post-content')).toBeVisible({ timeout: 15000 });
        await expect(
          page.locator('iframe, object, embed'),
          `${slug} (js=${javaScriptEnabled}) document must have 0 raw embeds`,
        ).toHaveCount(0);
        expect(
          embedRequests,
          `${slug} (js=${javaScriptEnabled}) must make 0 YouTube/nocookie requests`,
        ).toEqual([]);
        await context.close();
      }
    }
  });
});
