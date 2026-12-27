import { test, expect } from '@playwright/test';

// /blog/llms.txt and /blog/llms-articles.txt are built from WordPress on
// request (pages/api/llms-txt.ts via the rewrites in next.config.js). The
// mock WordPress (tests/mock-server.js, LlmsTxtPosts) serves three posts over
// two pages, so these also pin that the cursor is followed.
test.describe('llms.txt', () => {
    test('llms.txt serves the preface and the latest articles from WordPress', async ({ request, baseURL }) => {
        const response = await request.get(`${baseURL!}/llms.txt`);
        expect(response.status()).toBe(200);
        expect(response.headers()['content-type']).toContain('text/plain');
        expect(response.headers()['cache-control']).toContain('s-maxage=3600');

        const text = await response.text();
        expect(text.startsWith('# Keploy Blog')).toBe(true);
        expect(text).toContain('## Latest Articles');
        expect(text).toContain(
            '- [Newest Tech Post \\[Guide\\]](https://keploy.io/blog/technology/llms-tech-newest): Newest Tech Post [Guide] meta description'
        );
        expect(text).toContain('(https://keploy.io/blog/community/llms-community-post)');
        // Newest first within a category.
        expect(text.indexOf('llms-tech-newest')).toBeLessThan(text.indexOf('llms-tech-older'));
        expect(text).toContain('- [Every article](https://keploy.io/blog/llms-articles.txt)');
    });

    test('llms-articles.txt lists every published article', async ({ request, baseURL }) => {
        const response = await request.get(`${baseURL!}/llms-articles.txt`);
        expect(response.status()).toBe(200);
        const text = await response.text();
        expect(text).toContain('## Technology (2)');
        expect(text).toContain('## Community (1)');
        expect(text).toContain('(https://keploy.io/blog/technology/llms-tech-older)');
    });

    test('a query string (the monitor\'s edge cache bypass) still serves the right file', async ({ request, baseURL }) => {
        const response = await request.get(`${baseURL!}/llms-articles.txt?monitor=e2e`);
        expect(response.status()).toBe(200);
        expect((await response.text()).startsWith('# Keploy Blog: every article')).toBe(true);
    });

    test('llms-full.txt is still served as a static file', async ({ request, baseURL }) => {
        const response = await request.get(`${baseURL!}/llms-full.txt`);
        expect(response.status()).toBe(200);
        expect(await response.text()).toContain('keploy.io/blog');
    });
});
