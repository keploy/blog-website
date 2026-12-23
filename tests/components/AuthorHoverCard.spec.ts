import { test, expect } from '@playwright/test';

test.describe('AuthorHoverCard on blog cards', () => {
  test.beforeEach(async ({ page, baseURL }) => {
    await page.goto(`${baseURL!}/technology`);
    await page.waitForLoadState('domcontentloaded');
  });

  test('shows the author bio popup on hover', async ({ page }) => {
    const trigger = page.getByTestId('author-hover-trigger').first();
    await expect(trigger).toBeVisible();

    await trigger.hover();

    const popup = page.getByTestId('author-bio-popup');
    await expect(popup).toBeVisible();
    // Bio comes from the PublishPress author box via /api/author-profile.
    await expect(popup).toContainText('mock author writing about API testing');
  });

  test('opens on keyboard focus and closes on Escape', async ({ page }) => {
    const trigger = page.getByTestId('author-hover-trigger').first();
    await trigger.focus();

    const popup = page.getByTestId('author-bio-popup');
    await expect(popup).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(popup).toBeHidden();
  });

  test('opens on tap/click and closes on an outside click', async ({ page }) => {
    const trigger = page.getByTestId('author-hover-trigger').first();
    await trigger.click();

    const popup = page.getByTestId('author-bio-popup');
    await expect(popup).toBeVisible();

    await page.locator('h1').first().click();
    await expect(popup).toBeHidden();
  });
});
