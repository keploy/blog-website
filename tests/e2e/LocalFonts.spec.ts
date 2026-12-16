import { test, expect } from '@playwright/test';

const GOOGLE_FONT_HOST_RE = /^https?:\/\/fonts\.(googleapis|gstatic)\.com(\/|$)/i;

test.describe('Self-hosted local web fonts (next/font/local)', () => {
  test('Homepage and article page load local WOFF2 fonts with zero Google Fonts requests', async ({
    page,
    baseURL,
  }) => {
    const googleFontRequests: string[] = [];
    const localWoff2Responses: Array<{ url: string; status: number }> = [];

    page.on('request', (req) => {
      const url = req.url();
      if (GOOGLE_FONT_HOST_RE.test(url)) {
        googleFontRequests.push(url);
      }
    });

    page.on('response', (res) => {
      const url = res.url();
      if (/\/_next\/static\/media\/.*\.woff2(\?|$)/i.test(url)) {
        localWoff2Responses.push({ url, status: res.status() });
      }
    });

    // 1. Homepage
    await page.goto(baseURL!);
    await page.waitForLoadState('networkidle');

    // 2. Article page (uses --font-dm-sans for body/headings and --font-baloo for hero/UI)
    await page.goto(`${baseURL!}/technology/understanding-api-testing-with-keploy`);
    await page.waitForLoadState('networkidle');

    const fontCheck = await page.evaluate(async () => {
      await document.fonts.ready;

      const rootStyle = getComputedStyle(document.documentElement);
      const vars = {
        baloo: rootStyle.getPropertyValue('--font-baloo').trim(),
        dmSans: rootStyle.getPropertyValue('--font-dm-sans').trim(),
        lexend: rootStyle.getPropertyValue('--font-lexend').trim(),
      };

      const primaryFamily = (stack: string) => stack.split(',')[0].trim();
      const balooPrimary = primaryFamily(vars.baloo);
      const dmSansPrimary = primaryFamily(vars.dmSans);
      const lexendPrimary = primaryFamily(vars.lexend);

      // Explicitly load all required weights & styles (including DM Sans italic
      // and below-the-fold Lexend) to verify every vendored WOFF2 parses cleanly.
      const loadedFaces = await Promise.all([
        document.fonts.load(`400 16px ${balooPrimary}`),
        document.fonts.load(`700 16px ${balooPrimary}`),
        document.fonts.load(`400 16px ${dmSansPrimary}`),
        document.fonts.load(`italic 400 16px ${dmSansPrimary}`),
        document.fonts.load(`700 16px ${dmSansPrimary}`),
        document.fonts.load(`500 16px ${lexendPrimary}`),
        document.fonts.load(`700 16px ${lexendPrimary}`),
      ]);

      const h1 = document.querySelector('h1');
      const h1FontFamily = h1 ? getComputedStyle(h1).fontFamily : '';

      const preloadedFonts = Array.from(
        document.querySelectorAll('link[rel="preload"][as="font"]')
      ).map((el) => el.getAttribute('href') || '');

      return {
        vars,
        primaryFamilies: { balooPrimary, dmSansPrimary, lexendPrimary },
        loadedCounts: loadedFaces.map((faces) =>
          faces.filter((f) => f.status === 'loaded').length
        ),
        h1FontFamily,
        preloadedFonts,
      };
    });

    expect(googleFontRequests).toEqual([]);
    expect(localWoff2Responses.length).toBeGreaterThanOrEqual(4);
    for (const res of localWoff2Responses) {
      expect(res.status, `local WOFF2 asset failed: ${res.url}`).toBe(200);
    }

    expect(fontCheck.vars.baloo).toBeTruthy();
    expect(fontCheck.vars.dmSans).toBeTruthy();
    expect(fontCheck.vars.lexend).toBeTruthy();
    expect(fontCheck.primaryFamilies.balooPrimary).toMatch(/^['"]?__baloo2_/);
    expect(fontCheck.primaryFamilies.dmSansPrimary).toMatch(/^['"]?__dmSans_/);
    expect(fontCheck.primaryFamilies.lexendPrimary).toMatch(/^['"]?__lexend_/);

    // Every requested weight/style loaded at least one font face
    for (const count of fontCheck.loadedCounts) {
      expect(count).toBeGreaterThanOrEqual(1);
    }

    // Article H1 resolves to the local DM Sans family
    expect(fontCheck.h1FontFamily).toContain(
      fontCheck.primaryFamilies.dmSansPrimary.replace(/^['"]|['"]$/g, '')
    );

    // Lexend has preload: false, so at most 3 font files (baloo2 + dmSans normal/italic) are preloaded
    expect(fontCheck.preloadedFonts.length).toBeLessThanOrEqual(3);
  });
});
