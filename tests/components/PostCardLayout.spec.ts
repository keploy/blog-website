import { test, expect, Locator } from '@playwright/test';

async function cardHeights(cards: Locator): Promise<number[]> {
  const count = await cards.count();
  const heights: number[] = [];
  for (let i = 0; i < count; i++) {
    const box = await cards.nth(i).boundingBox();
    expect(box, `card ${i} should have a box`).not.toBeNull();
    heights.push(Math.round(box!.height));
  }
  return heights;
}

test.describe('PostCard & HeroPost layout consistency', () => {
  test('all post cards in a grid share the same height', async ({ page, baseURL }) => {
    await page.goto(baseURL!);
    const cards = page.getByTestId('post-grid').first().getByTestId('post-card');
    await expect(cards.first()).toBeVisible();

    const heights = await cardHeights(cards);
    expect(heights.length).toBeGreaterThan(1);
    expect(new Set(heights).size).toBe(1);
  });

  test('card image fills a fixed 16:9 frame', async ({ page, baseURL }) => {
    await page.goto(baseURL!);
    const card = page.getByTestId('post-card').first();
    await expect(card).toBeVisible();

    // First descendant div is the image frame (aspect-video).
    const frame = card.locator('div').first();
    const image = frame.locator('img').first();
    await expect(image).toBeVisible();

    const frameBox = (await frame.boundingBox())!;
    const imageBox = (await image.boundingBox())!;
    expect(frameBox.height / frameBox.width).toBeCloseTo(9 / 16, 1);
    expect(Math.abs(frameBox.width - imageBox.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(frameBox.height - imageBox.height)).toBeLessThanOrEqual(1);
  });

  test('hero post image is constrained to a fixed 16:9 frame', async ({ page, baseURL }) => {
    await page.goto(`${baseURL!}/technology`);
    const hero = page
      .locator('section')
      .filter({ has: page.getByTestId('hero-post-title') })
      .first();
    await expect(hero.getByTestId('hero-post-title')).toBeVisible();

    const image = hero.locator('img').first();
    await expect(image).toBeVisible();
    const imageBox = (await image.boundingBox())!;
    expect(imageBox.height / imageBox.width).toBeCloseTo(9 / 16, 1);
  });

  test('cards stay uniform and full width on mobile', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(baseURL!);

    const grid = page.getByTestId('post-grid').first();
    const cards = grid.getByTestId('post-card');
    await expect(cards.first()).toBeVisible();

    const heights = await cardHeights(cards);
    expect(new Set(heights).size).toBe(1);

    // Single column on mobile: the card spans the grid width.
    const gridBox = (await grid.boundingBox())!;
    const cardBox = (await cards.first().boundingBox())!;
    expect(Math.abs(gridBox.width - cardBox.width)).toBeLessThanOrEqual(1);
  });
});
