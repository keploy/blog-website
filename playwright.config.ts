import { defineConfig, devices } from '@playwright/test';

/**
 * Read environment variables from file.
 * https://github.com/motdotla/dotenv
 */
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
const envTestPath = path.resolve(__dirname, '.env.test');
if (fs.existsSync(envTestPath)) {
  dotenv.config({ path: envTestPath });
} else {
  console.warn(
    `No .env.test file found at "${envTestPath}". ` +
      'Playwright will use environment variables from the runner and built-in defaults.'
  );
}

const BASE_URL = process.env.BASE_URL || 'http://localhost:3000/blog';
const GRAPHQL_API_URL = process.env.PLAYWRIGHT_GRAPHQL_URL || 'http://localhost:4000/graphql';
const UI_CAPTURE_INGEST_URL = new URL('/ui/v1/ingest', GRAPHQL_API_URL).href;

/**
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
  testDir: './tests',

  // tests/lib/** are node:test unit tests, run by `npm run test:unit` — not
  // Playwright specs. Playwright's default testMatch is
  // `**/*.@(spec|test).?(c|m)[jt]s?(x)`, which matches *.test.ts, so without
  // this Playwright imports them during collection. Importing a node:test file
  // outside node's own runner EXECUTES it, leaking its console output and
  // process.env mutations into the e2e run.
  testIgnore: '**/lib/**',

  /* Output directory for test artifacts */
  outputDir: 'test-results',

  /* Run tests in files in parallel */
  fullyParallel: true,
  /* Fail the build on CI if you accidentally left test.only in the source code. */
  forbidOnly: !!process.env.CI,
  /* Retry on CI only */
  retries: process.env.CI ? 1 : 0,
  /* Opt out of parallel tests on CI. */
  workers: process.env.CI ? 1 : 4,

  /* Reporter to use. See https://playwright.dev/docs/test-reporters */
  reporter: [['html'], ['list'], ['github']],

  /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */



  /* Maximum time one test can run */
  timeout: process.env.TEST_TIMEOUT ? parseInt(process.env.TEST_TIMEOUT) : 60000,

  /* Expect timeout */
  expect: {
    timeout: process.env.TEST_EXPECT_TIMEOUT ? parseInt(process.env.TEST_EXPECT_TIMEOUT) : 10000,
  },

  use: {
    /* Base URL to use in actions like `await page.goto('')`. */
    baseURL: BASE_URL,

    /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
    trace: 'on-first-retry',

    /* Capture screenshots and videos on failure */
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',

    /* Timeouts */
    actionTimeout: process.env.TEST_ACTION_TIMEOUT ? parseInt(process.env.TEST_ACTION_TIMEOUT) : 15000,
    navigationTimeout: process.env.TEST_NAVIGATION_TIMEOUT ? parseInt(process.env.TEST_NAVIGATION_TIMEOUT) : 60000,

    /* Network */
    offline: false,
  },

  /* Configure projects for major browsers */
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },

    /*
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'] },
    },

    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'] },
    },
    */

    // Mobile responsive tests use explicit viewport overrides within
    // test.describe blocks (see tests/responsive/) instead of separate
    // browser projects — same rendering engine, just different viewport.
  ],

  /* Run mock GraphQL server + Next.js dev server before starting the tests */
  webServer: [
    {
      command: 'node tests/mock-server.js',
      url: 'http://localhost:4000/graphql',
      reuseExistingServer: !process.env.CI,
      timeout: 10000,
      stdout: 'pipe',
      stderr: 'pipe',
    },
    {
      command: 'npm run build && npm start',
      url: BASE_URL,
      reuseExistingServer: !process.env.CI,
      timeout: process.env.CI ? 180000 : 120000,
      stdout: 'ignore',
      stderr: 'pipe',
      env: {
        WORDPRESS_API_URL: GRAPHQL_API_URL,
        NEXT_PUBLIC_WORDPRESS_API_URL: GRAPHQL_API_URL,
        // Keploy UI capture on for every test, posting to the mock server's
        // ingest stub (tests/mock-server.js), as production posts to api.keploy.io.
        NEXT_PUBLIC_KEPLOY_UI_CAPTURE_API_KEY: 'kep_e2e_ingest_stub',
        NEXT_PUBLIC_KEPLOY_UI_CAPTURE_ENDPOINT: UI_CAPTURE_INGEST_URL,
        // Point newsletter at the mock server's legacy /query URL so E2E proves
        // both the automatic /query -> /public/newsletter rewrite AND real
        // cross-origin CORS (http://localhost:3000 -> http://localhost:4000).
        NEXT_PUBLIC_NEWS_LETTER_SUBSCRIPTION_URL: new URL('/query', GRAPHQL_API_URL).href,
        // Keep /blog-mql and reCAPTCHA Enterprise script local to mock-server.js
        // so E2E tests (including the no-route CORS test) never hit production
        // telemetry.keploy.io or Google during CI runs.
        NEXT_PUBLIC_TELEMETRY_URL: new URL('/', GRAPHQL_API_URL).origin,
        NEXT_PUBLIC_RECAPTCHA_SCRIPT_URL: new URL('/recaptcha/enterprise.js', GRAPHQL_API_URL).href,
      },
    },
  ],
});
