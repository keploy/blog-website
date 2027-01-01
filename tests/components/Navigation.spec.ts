import { test, expect } from '@playwright/test';

// The blog's navbar is a copy of the landing site's (keploy.io), so its links
// point at https://keploy.io rather than at blog pages.
test.describe('Navigation Component', () => {
  test.beforeEach(async ({ page, baseURL }) => {
    await page.goto(baseURL!);
    await page.waitForLoadState('domcontentloaded');
  });

  test('should display the Keploy logo linking to the landing site', async ({ page }) => {
    const logoLink = page.getByTestId('navbar').getByRole('link', { name: 'Keploy home' });
    await expect(logoLink).toBeVisible();
    await expect(logoLink).toHaveAttribute('href', 'https://keploy.io/');
  });

  test('should show the landing menus and CTAs on desktop', async ({ page }) => {
    const navbar = page.getByTestId('navbar');
    for (const name of ['Products', 'Solutions', 'Developers', 'Resources']) {
      await expect(navbar.getByRole('button', { name })).toBeVisible();
    }
    await expect(navbar.getByRole('link', { name: 'Pricing' })).toHaveAttribute('href', 'https://keploy.io/pricing');
    await expect(navbar.getByRole('link', { name: 'Book a call' })).toHaveAttribute('href', /calendar\.app\.google/);
    await expect(navbar.getByRole('link', { name: 'Sign In' })).toHaveAttribute('href', 'https://app.keploy.io/');
  });

  test('should not show blog-only navigation', async ({ page }) => {
    const navbar = page.getByTestId('navbar');
    await expect(navbar.getByRole('link', { name: 'Technology', exact: true })).toHaveCount(0);
    await expect(navbar.getByRole('link', { name: 'Community', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Open search' })).toHaveCount(0);
  });

  test('should open the Products menu with links to keploy.io', async ({ page }) => {
    const navbar = page.getByTestId('navbar');
    await navbar.getByRole('button', { name: 'Products' }).hover();
    const card = navbar.getByRole('link', { name: /Regression Testing/ });
    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute('href', 'https://keploy.io/regression-testing');
  });

  test('should never link menu items to blog-relative paths', async ({ page }) => {
    const navbar = page.getByTestId('navbar');
    for (const name of ['Products', 'Solutions', 'Developers', 'Resources']) {
      await navbar.getByRole('button', { name }).hover();
      await page.waitForTimeout(300);
      const hrefs = await navbar.locator('a[href]').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
      expect(hrefs.filter((h) => h && h.startsWith('/blog')), `${name} menu`).toEqual([]);
    }
  });

  test('should update navbar appearance on scroll', async ({ page }) => {
    const header = page.locator('header').filter({ has: page.getByTestId('navbar') });
    await expect(header).toHaveClass(/bg-transparent/);
    await page.evaluate(() => window.scrollBy(0, 200));
    await expect(header).not.toHaveClass(/bg-transparent/);
  });

  test('should keep navigation visible at all scroll positions', async ({ page }) => {
    await page.evaluate(() => window.scrollTo(0, 500));
    await expect(page.getByTestId('navbar').first()).toBeVisible();
  });
});
