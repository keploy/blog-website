import { test, expect, type Locator, type Route } from '@playwright/test';

const POST = '/technology/youtube-embed-post';
const FIRST = 'W6kh-TCUQH0';
const SECOND = 'Xc9wK2pLm3Q';

/**
 * Click-to-load YouTube players (lib/youtube.ts, components/post-body.tsx) on
 * the mock server's video post. Nothing leaves the machine: a watch-page
 * navigation is answered with a 204, so the tab stays where it is, and the
 * player and poster hosts get empty responses.
 */
test.describe('Click-to-load YouTube player', () => {
  let watchRequests: string[];

  test.beforeEach(async ({ context, page, baseURL }) => {
    watchRequests = [];
    await context.route(/^https:\/\/www\.youtube\.com\/watch/, (route: Route) => {
      watchRequests.push(route.request().url());
      return route.fulfill({ status: 204 });
    });
    await context.route(/^https:\/\/www\.youtube-nocookie\.com\//, (route: Route) =>
      route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>player</title>' })
    );
    await context.route(/^https:\/\/i\.ytimg\.com\//, (route: Route) => route.fulfill({ status: 204 }));

    await page.goto(`${baseURL!}${POST}`);
    await expect(page.getByTestId('blog-video')).toHaveCount(2);
  });

  /** A click before hydration just follows the link (the 204 above), so retry until the handler takes it. */
  async function play(player: Locator) {
    await expect(async () => {
      await player.locator('a.blog-video__play').click({ timeout: 2000 });
      await expect(player.locator('iframe')).toBeAttached({ timeout: 1000 });
    }).toPass({ timeout: 20000 });
  }

  test('a plain click swaps the poster for a focused youtube-nocookie iframe', async ({ page }) => {
    const player = page.getByTestId('blog-video').first();
    const poster = player.locator('a.blog-video__play');
    await expect(poster).toHaveAttribute('href', `https://www.youtube.com/watch?v=${FIRST}&t=42s`);

    await play(player);

    const iframe = player.locator('iframe');
    const src = new URL((await iframe.getAttribute('src'))!);
    expect(`${src.origin}${src.pathname}`).toBe(`https://www.youtube-nocookie.com/embed/${FIRST}`);
    expect(src.searchParams.get('autoplay')).toBe('1');
    expect(src.searchParams.get('start')).toBe('42');
    await expect(poster).toHaveCount(0);
    await expect(iframe).toBeFocused();
    expect(new URL(page.url()).pathname).toBe(`/blog${POST}`);
  });

  test('a modified click leaves the poster alone and opens YouTube', async ({ page }) => {
    const [first, second] = [page.getByTestId('blog-video').nth(0), page.getByTestId('blog-video').nth(1)];
    // The handler is attached once the first player swaps on a plain click.
    await play(first);

    await second.locator('a.blog-video__play').click({ modifiers: ['ControlOrMeta'] });

    await expect.poll(() => watchRequests.some((url) => url.includes(`v=${SECOND}`))).toBe(true);
    await expect(second.locator('a.blog-video__play')).toBeVisible();
    await expect(second.locator('iframe')).toHaveCount(0);
  });
});
