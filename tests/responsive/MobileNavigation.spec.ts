import { test, expect, type Page } from '@playwright/test';

async function openMenu(page: Page) {
    await page.locator('[data-mobile-nav-trigger="true"]').click();
    const menu = page.getByRole('dialog', { name: 'Menu' });
    await expect(menu).toBeVisible({ timeout: 5000 });
    return menu;
}

// Same mobile sheet as the landing site's navbar.
test.describe('Mobile Navigation — Responsive', () => {
    test.use({ viewport: { width: 375, height: 812 } });

    test.beforeEach(async ({ page, baseURL }) => {
        await page.goto(baseURL!);
        await page.waitForLoadState('domcontentloaded');
    });

    test('should hide desktop CTAs on mobile', async ({ page }) => {
        await expect(page.getByTestId('navbar').getByRole('link', { name: 'Sign In' })).not.toBeVisible();
        await expect(page.getByTestId('navbar').getByRole('link', { name: 'Book a call' })).not.toBeVisible();
    });

    test('should display every section in the mobile menu', async ({ page }) => {
        const menu = await openMenu(page);
        for (const name of ['Products', 'Solutions', 'Developers', 'Resources']) {
            await expect(menu.getByRole('button', { name })).toBeVisible();
        }
        await expect(menu.getByRole('link', { name: 'Pricing' })).toHaveAttribute('href', 'https://keploy.io/pricing');
    });

    test('should expand a section in the mobile menu', async ({ page }) => {
        const menu = await openMenu(page);
        await menu.getByRole('button', { name: 'Solutions' }).click();
        await expect(menu.getByRole('link', { name: 'Unit Testing' })).toHaveAttribute('href', 'https://keploy.io/unit-test-generator');
    });

    test('should show the CTAs in the mobile menu', async ({ page }) => {
        const menu = await openMenu(page);
        await expect(menu.getByRole('link', { name: 'Try for Free' })).toBeVisible();
        await expect(menu.getByRole('link', { name: 'Book a call' })).toBeVisible();
    });

    test('should close the mobile menu', async ({ page }) => {
        const menu = await openMenu(page);
        await menu.getByRole('button', { name: 'Close' }).click();
        await expect(menu).not.toBeVisible();
    });

    test('should display the Keploy logo on mobile', async ({ page }) => {
        await expect(page.getByTestId('navbar').getByRole('link', { name: 'Keploy home' })).toBeVisible();
    });
});
