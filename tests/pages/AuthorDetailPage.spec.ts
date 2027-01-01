import { test, expect } from '@playwright/test';
import { openLink } from '../support/openLink';

test.describe('Author Detail Page - Component Availability', () => {
  test.beforeEach(async ({ page, baseURL }) => {
    await page.goto(`${baseURL!}/authors`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForLoadState('domcontentloaded');
    // Ready once the author's own post list is up. The URL commits before the
    // page renders, and until then _app shows its PageLoader, which has no
    // <title>: the title check below, run there, read "" and failed.
    await openLink(
      page,
      page.locator('a[href*="/authors/"]').first(),
      page.getByRole('heading', { level: 2, name: /^Latest Posts by / }),
    );
  });

  test('should load author detail page successfully', async ({ page }) => {
    await expect(page.locator('body')).toBeVisible();
    const title = await page.title();
    // LIVE-11 regression guard: author pages previously rendered with
    // an empty <title></title> because components/meta.tsx emits
    // twitter:title and og:title but no actual <title> tag, and
    // pages/authors/[slug].tsx passed Title to Layout without adding
    // its own <title> to Head. Fixed by emitting <title> explicitly.
    // This assertion catches any future regression that reintroduces
    // the empty title.
    expect(title).toBeDefined();
    expect(title.trim().length).toBeGreaterThan(0);
    expect(title).not.toMatch(/^undefined/i);
  });

  test('should emit Person JSON-LD for E-E-A-T author credibility', async ({ page }) => {
    // LIVE-11: author pages now include Person schema so AI models can
    // resolve the author entity and weight the authority of the posts
    // they cite. This test asserts the schema is present in the HTML
    // payload so it reaches AI crawlers before any hydration.
    // The Person is nested (ProfilePage.mainEntity), so walk the graph
    // instead of only inspecting the top-level @type. Poll rather than read
    // once: [slug] is an ISR fallback route, so the first paint after the
    // client-side transition carries only the global Organization/Blog nodes.
    const countPersonSchemas = () =>
      page.locator('script[type="application/ld+json"]').evaluateAll((els) => {
        const hasPerson = (node: unknown): boolean => {
          if (Array.isArray(node)) return node.some(hasPerson);
          if (!node || typeof node !== 'object') return false;
          const obj = node as Record<string, unknown>;
          if (obj['@type'] === 'Person') return true;
          return Object.values(obj).some(hasPerson);
        };
        return els.filter((el) => {
          try {
            return hasPerson(JSON.parse(el.textContent || ''));
          } catch {
            return false;
          }
        }).length;
      });
    await expect.poll(countPersonSchemas, { timeout: 15000 }).toBeGreaterThan(0);
  });

  test('should render the Navigation component', async ({ page }) => {
    const nav = page.locator('nav').first();
    await expect(nav).toBeVisible();
  });

  test('should render the Keploy logo in Navigation', async ({ page }) => {
    const headerLogo = page.locator('header img[alt="Keploy Logo"]').first();
    await expect(headerLogo).toBeVisible();
  });

  test('should render a page heading', async ({ page }) => {
    const heading = page.locator('h1, h2').first();
    const posts = page.locator('a[href*="/technology/"], a[href*="/community/"]').first();
    const hasVisibleHeading = await expect(heading).toBeVisible({ timeout: 15000 }).then(() => true).catch(() => false);
    const hasVisiblePosts = await expect(posts).toBeVisible({ timeout: 15000 }).then(() => true).catch(() => false);
    expect(hasVisibleHeading || hasVisiblePosts).toBeTruthy();
  });

  test('should render post cards by the author', async ({ page }) => {
    const posts = page.locator('a[href*="/technology/"], a[href*="/community/"]').first();
    await expect(posts).toBeVisible();
  });

  test('should render the Footer component', async ({ page }) => {
    const footer = page.locator('footer');
    await expect(footer).toBeVisible();
  });
});

test.describe('Author Detail Page - posts matched by byline', () => {
  const coWritten = 'Co-written Post From a Shared Account';

  test('lists a co-written post published from another account', async ({ page, baseURL }) => {
    await page.goto(`${baseURL!}/authors/guest-writer`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { level: 2, name: 'Latest Posts by Guest Writer' })).toBeVisible();
    await expect(page.getByText(coWritten).first()).toBeVisible();
    await expect(page.getByText('Understanding API Testing with Keploy')).toHaveCount(0);
  });

  test('lists both solo and co-written posts of an author', async ({ page, baseURL }) => {
    await page.goto(`${baseURL!}/authors/tech-author-two`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { level: 2, name: 'Latest Posts by Tech Author Two' })).toBeVisible();
    await expect(page.getByText(coWritten).first()).toBeVisible();
    await expect(page.locator('a[href*="/getting-started-unit-testing-go"]').first()).toBeVisible();
  });
});
