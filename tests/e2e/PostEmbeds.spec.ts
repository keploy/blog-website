import { test, expect } from '@playwright/test';

const buildFixtureUrl = (baseURL?: string) =>
  baseURL
    ? `${baseURL.replace(/\/$/, '')}/community/embed-consent-e2e-fixture`
    : 'http://localhost:3000/blog/community/embed-consent-e2e-fixture';

test.describe('Post Body Third-Party Embed Sanitization', () => {
  test('SSR HTML renders zero raw iframes and rewrites YouTube and third-party embeds', async ({ request, baseURL }) => {
    const res = await request.get(buildFixtureUrl(baseURL));
    expect(res.status()).toBe(200);
    const html = await res.text();
    const renderedHtml = html.replace(
      /<script\s+id="__NEXT_DATA__"[^>]*>[\s\S]*?<\/script>/i,
      '',
    );

    expect(html).not.toMatch(/<iframe\b/i);
    expect(renderedHtml).not.toMatch(/<iframe\b/i);
    expect(renderedHtml).toContain('data-keploy-yt-embed="PUgwmeYPKR4"');
    expect(renderedHtml).toContain('data-keploy-yt-start="15"');
    expect(renderedHtml).toContain('https://www.youtube.com/watch?v=PUgwmeYPKR4');
    expect(renderedHtml).toContain('https://codepen.io/keploy/embed/demo-pen');
    expect(renderedHtml).not.toMatch(/javascript:/i);
  });

  test('loads zero YouTube/CodePen requests on initial render and mounts youtube-nocookie iframe only on click', async ({ page, baseURL }) => {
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

    await page.goto(buildFixtureUrl(baseURL), { waitUntil: 'domcontentloaded' });

    const postContent = page.getByTestId('post-content');
    await expect(postContent).toBeVisible({ timeout: 15000 });

    // Zero raw iframes in initial DOM and zero third-party embed network calls
    await expect(postContent.locator('iframe')).toHaveCount(0);
    expect(thirdPartyEmbedRequests).toEqual([]);

    // YouTube placeholder card has Play video button and Watch on YouTube fallback
    const playButton = postContent.locator('button[data-keploy-yt-embed="PUgwmeYPKR4"]');
    await expect(playButton).toBeVisible();
    await expect(playButton).toContainText('Play video');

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

    // Clicking "Play video" mounts a youtube-nocookie.com iframe
    await playButton.click();

    const mountedFrame = postContent.locator('[data-keploy-yt-card="PUgwmeYPKR4"] iframe');
    await expect(mountedFrame).toHaveCount(1);
    await expect(mountedFrame).toHaveAttribute(
      'src',
      'https://www.youtube-nocookie.com/embed/PUgwmeYPKR4?autoplay=1&rel=0&start=15',
    );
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
});
