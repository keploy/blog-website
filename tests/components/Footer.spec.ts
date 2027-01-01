import { test, expect } from '@playwright/test';

test.describe('Footer Component', () => {
  test.beforeEach(async ({ page, baseURL }) => {
    await page.goto(baseURL!, { timeout: 60000 });
    await page.waitForLoadState('domcontentloaded');
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  });

  test('should display footer element', async ({ page }) => {
    const footer = page.locator('[data-testid="site-footer"]');
    await expect(footer).toBeVisible({ timeout: 15000 });
  });

  test('should display Keploy logo in footer', async ({ page }) => {
    const footer = page.locator('[data-testid="site-footer"]');
    const logo = footer.locator('img[alt="Keploy Logo"]');
    await expect(logo).toBeVisible({ timeout: 15000 });
  });

  test('should have clickable logo linking to main site', async ({ page }) => {
    const footer = page.locator('[data-testid="site-footer"]');
    const logoLink = footer.locator('a').filter({ has: page.locator('img[alt="Keploy Logo"]') }).first();
    await expect(logoLink).toBeVisible({ timeout: 15000 });
    await expect(logoLink).toHaveAttribute('href', /keploy\.io/);
  });

  test('should display every landing footer column', async ({ page }) => {
    const footer = page.getByTestId('site-footer');
    for (const name of ['Products', 'Solutions', 'Learn', 'Documentation', 'Resources', 'Company', 'Compare Pages', 'Stack Testing', 'Changelog']) {
      await expect(footer.getByRole('heading', { name, exact: true })).toBeVisible();
    }
  });

  test('landing links should be absolute, not under the /blog basePath', async ({ page }) => {
    const footer = page.getByTestId('site-footer');
    await expect(footer.getByRole('link', { name: 'API Testing', exact: true })).toHaveAttribute('href', 'https://keploy.io/api-testing');
    await expect(footer.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', 'https://keploy.io/legal/privacy-policy');
    await expect(footer.locator('a[href^="/"]')).toHaveCount(0);
  });

  test('should link to blog search, tags and authors', async ({ page }) => {
    const footer = page.getByTestId('site-footer');
    await expect(footer.getByRole('link', { name: 'Search the Blog' })).toHaveAttribute('href', 'https://keploy.io/blog/search');
    await expect(footer.getByRole('link', { name: 'Blog Tags' })).toHaveAttribute('href', 'https://keploy.io/blog/tag');
    await expect(footer.getByRole('link', { name: 'Blog Authors' })).toHaveAttribute('href', 'https://keploy.io/blog/authors');
  });

  test('should keep the cookie and privacy controls', async ({ page }) => {
    await expect(page.getByTestId('footer-cookie-settings')).toBeVisible();
    await expect(page.getByTestId('footer-do-not-sell-share')).toBeVisible();
  });

  test('should line up the legal links with the contact lines', async ({ page }) => {
    const footer = page.getByTestId('site-footer');
    const top = async (locator: ReturnType<typeof footer.getByText>) => (await locator.boundingBox())!.y;
    const address = await top(footer.getByText('850 New Burton Road'));
    const privacy = await top(footer.getByRole('link', { name: 'Privacy Policy' }));
    expect(Math.abs(address - privacy)).toBeLessThan(4);
    await expect(footer.getByText(/© 20\d\d Keploy Inc/)).toBeVisible();
  });

  test('should display Twitter/X social link', async ({ page }) => {
    const footer = page.locator('[data-testid="site-footer"]');
    const twitterLink = footer.locator('a[href*="twitter.com"], a[href*="x.com"]').first();
    await expect(twitterLink).toBeVisible();
    await expect(twitterLink).toHaveAttribute('target', '_blank');
  });

  test('should display GitHub social link', async ({ page }) => {
    const footer = page.locator('[data-testid="site-footer"]');
    const githubLink = footer.locator('a[href*="github.com/keploy"]').first();
    await expect(githubLink).toBeVisible({ timeout: 15000 });
    await expect(githubLink).toHaveAttribute('target', '_blank');
  });

  test('should display LinkedIn social link', async ({ page }) => {
    const footer = page.locator('[data-testid="site-footer"]');
    const linkedinLink = footer.locator('a[href*="linkedin.com"]').first();
    await expect(linkedinLink).toBeVisible({ timeout: 15000 });
    await expect(linkedinLink).toHaveAttribute('target', '_blank');
  });

  test('should display YouTube social link', async ({ page }) => {
    const footer = page.locator('[data-testid="site-footer"]');
    const youtubeLink = footer.locator('a[href*="youtube.com"]').first();
    await expect(youtubeLink).toBeVisible({ timeout: 15000 });
    await expect(youtubeLink).toHaveAttribute('target', '_blank');
  });

  test('all social links should open in new tab', async ({ page }) => {
    const footer = page.locator('[data-testid="site-footer"]');
    const twitterLink = footer.locator('a[href*="twitter.com"], a[href*="x.com"]').first();
    await expect(twitterLink).toBeVisible();
    await expect(twitterLink).toHaveAttribute('target', '_blank');
    await expect(twitterLink).toHaveAttribute('rel', /noopener/);
  });

  test('should have accessible social link labels', async ({ page }) => {
    const footer = page.locator('[data-testid="site-footer"]');
    const githubLink = footer.locator('a[href*="github.com"]').first();
    await expect(githubLink).toBeVisible();
    // Verify it either has an aria-label or accessible text (sr-only)
    const ariaLabel = await githubLink.getAttribute('aria-label');
    const srOnlyText = await githubLink.locator('.sr-only').first().textContent().catch(() => '');
    expect(ariaLabel || srOnlyText?.trim()).toBeTruthy();
  });

  test('should display multiple footer links', async ({ page }) => {
    const footer = page.locator('[data-testid="site-footer"]');
    const allLinks = footer.locator('a');
    await expect(allLinks.nth(10)).toBeAttached();
  });
});
