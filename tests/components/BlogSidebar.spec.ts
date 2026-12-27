import { test, expect, Page } from '@playwright/test';
import { openPost } from '../support/openLink';

/** Open the first technology post from its index page. */
async function openTechnologyPost(page: Page, baseURL: string | undefined) {
  const indexUrl = baseURL
    ? `${baseURL}/technology`
    : 'http://localhost:3000/blog/technology';
  await page.goto(indexUrl);
  await page.waitForLoadState('domcontentloaded');
  await openPost(page, page.locator('a[href*="/technology/"]').first());
}

const visibleMostPopular = (page: Page) =>
  page.locator('[data-testid^="sidebar-most-popular-"]:visible').first();

test.describe('BlogSidebar - Most Popular', () => {
  test('renders a labelled Most Popular list of other posts on a post page', async ({
    page,
    baseURL,
  }) => {
    await openTechnologyPost(page, baseURL);

    const section = visibleMostPopular(page);
    await expect(section).toBeVisible({ timeout: 15000 });

    // The nav is labelled by its own visible heading (accessible name).
    const heading = section.getByRole('heading', { name: 'Most Popular' });
    await expect(heading).toBeVisible();

    const links = section.locator('ul li a');
    await expect(links.first()).toBeVisible();

    // Entries link to other technology posts and never back to this page.
    const currentPath = new URL(page.url()).pathname;
    const hrefs = await links.evaluateAll((anchors) =>
      anchors.map((a) => (a as HTMLAnchorElement).getAttribute('href') || '')
    );
    expect(hrefs.length).toBeGreaterThan(0);
    for (const href of hrefs) {
      expect(href).toContain('/technology/');
      expect(new URL(href, page.url()).pathname).not.toBe(currentPath);
    }

    // Each row carries a thumbnail (or rank chip) and a title.
    const firstRow = links.first();
    await expect(firstRow.locator('img, [aria-hidden="true"]').first()).toBeVisible();
    expect((await firstRow.textContent())?.trim().length).toBeGreaterThan(0);
  });

  test('most popular is listed once per sidebar placement, with unique heading ids', async ({
    page,
    baseURL,
  }) => {
    await openTechnologyPost(page, baseURL);
    await expect(visibleMostPopular(page)).toBeVisible({ timeout: 15000 });

    // Both sidebar copies (desktop + inline) exist in the DOM; the hidden one
    // must not duplicate the heading id.
    const ids = await page.evaluate(() =>
      Array.from(document.querySelectorAll('[id^="sidebar-most-popular-heading-"]')).map(
        (el) => el.id
      )
    );
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
