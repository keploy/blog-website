import { test, expect, type Page } from '@playwright/test';
import { openPost } from '../support/openLink';

const HIDE_UNTIL_SCROLLED = 1200;

async function openFirstTechnologyPost(page: Page, baseURL: string | undefined) {
  const targetUrl = baseURL ? `${baseURL}/technology` : 'http://localhost:3000/blog/technology';
  await page.goto(targetUrl);
  await page.waitForLoadState('domcontentloaded');
  await openPost(page, page.locator('a[href*="/technology/"]').first());
  await page.waitForSelector('#post-body-check');
}

test.describe('Sticky social share', () => {
  test.describe('desktop sidebar', () => {
    test.use({
      viewport: { width: 1920, height: 1080 },
      permissions: ['clipboard-read', 'clipboard-write'],
    });

    test.beforeEach(async ({ page, baseURL }) => {
      await openFirstTechnologyPost(page, baseURL);
    });

    test('sits below the ad banner with labelled share targets', async ({ page }) => {
      const share = page.getByTestId('sidebar-share-desktop');
      const ad = page.getByTestId('sidebar-ad-desktop');
      await expect(share).toBeVisible({ timeout: 15000 });
      await expect(ad).toBeVisible();

      const shareBox = await share.boundingBox();
      const adBox = await ad.boundingBox();
      expect(shareBox, 'share block must render').not.toBeNull();
      expect(adBox, 'ad banner must render').not.toBeNull();
      expect(shareBox!.y).toBeGreaterThan(adBox!.y + adBox!.height - 1);

      const group = share.getByTestId('share-buttons');
      await expect(group).toHaveAttribute('role', 'group');
      await expect(group).toHaveAttribute('aria-label', 'Share this article');

      for (const [testId, label, href] of [
        ['share-x', /Share on X/, /^https:\/\/twitter\.com\/share\?url=/],
        ['share-facebook', /Share on Facebook/, /^https:\/\/www\.facebook\.com\/sharer\/sharer\.php\?u=/],
        ['share-linkedin', /Share on LinkedIn/, /^https:\/\/www\.linkedin\.com\/shareArticle\?url=/],
      ] as const) {
        const link = group.getByTestId(testId);
        await expect(link).toHaveAttribute('aria-label', label);
        await expect(link).toHaveAttribute('href', href);
        await expect(link).toHaveAttribute('target', '_blank');
        await expect(link).toHaveAttribute('rel', /noopener/);
      }
      await expect(group.getByTestId('share-copy')).toHaveAttribute(
        'aria-label',
        'Copy link to this article'
      );
    });

    test('stays pinned below the fixed header while the article scrolls', async ({ page }) => {
      const share = page.getByTestId('sidebar-share-desktop');
      const header = page.locator('header').first();
      await expect(share).toBeVisible({ timeout: 15000 });

      await page.evaluate((y) => window.scrollTo(0, y), HIDE_UNTIL_SCROLLED);
      await page.waitForTimeout(300);

      const shareBox = await share.boundingBox();
      const headerBox = await header.boundingBox();
      expect(shareBox).not.toBeNull();
      expect(headerBox).not.toBeNull();
      expect(shareBox!.y).toBeGreaterThanOrEqual(headerBox!.y + headerBox!.height - 1);
      expect(shareBox!.y + shareBox!.height).toBeLessThanOrEqual(1080);
    });

    test('copy link copies the canonical post URL and announces it', async ({ page }) => {
      const share = page.getByTestId('sidebar-share-desktop');
      await expect(share).toBeVisible({ timeout: 15000 });

      await share.getByTestId('share-copy').click();
      await expect(share.getByRole('status')).toHaveText('Copied!');

      const clipboard = await page.evaluate(() => navigator.clipboard.readText());
      expect(clipboard).toMatch(/^https:\/\/keploy\.io\/blog\/technology\/[^?#]+$/);
    });
  });

  test.describe('compact bar on mobile', () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test.beforeEach(async ({ page, baseURL }) => {
      await openFirstTechnologyPost(page, baseURL);
    });

    test('is shown instead of the desktop sidebar', async ({ page }) => {
      await expect(page.getByTestId('sticky-share')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('sidebar-share-desktop')).toBeHidden();
    });

    test('sticks under the fixed header while scrolling', async ({ page }) => {
      const bar = page.getByTestId('sticky-share');
      const header = page.locator('header').first();
      await expect(bar).toBeVisible({ timeout: 15000 });

      await page.evaluate((y) => window.scrollTo(0, y), HIDE_UNTIL_SCROLLED);
      await page.waitForTimeout(300);

      const barBox = await bar.boundingBox();
      const headerBox = await header.boundingBox();
      expect(barBox).not.toBeNull();
      expect(headerBox).not.toBeNull();
      expect(barBox!.y).toBeGreaterThanOrEqual(headerBox!.y + headerBox!.height - 1);
      expect(barBox!.y).toBeLessThanOrEqual(headerBox!.y + headerBox!.height + 8);

      // The bar stays inside the reading column and keeps working targets.
      expect(barBox!.x).toBeGreaterThanOrEqual(0);
      expect(barBox!.x + barBox!.width).toBeLessThanOrEqual(390);
      await expect(bar.getByTestId('share-x')).toHaveAttribute('aria-label', /Share on X/);
      await expect(bar.getByTestId('share-copy')).toBeVisible();
    });
  });
});
