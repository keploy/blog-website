// warm-llms-txt.ts
//
// Run after each push to main (.github/workflows/llms-txt-warm.yml):
//
//   npm run warm:llms-txt                       request both files now
//   npm run warm:llms-txt -- --wait-for-deploy  first wait for the new
//                                               production deploy to go live
//
// /blog/llms.txt and /blog/llms-articles.txt are built from WordPress on
// request (pages/api/llms-txt.ts) and the edge cache starts empty on each
// deploy, so the first request after a deploy waits for a full build (about
// 12s). This makes that request, on the plain URLs (no query string, unlike
// check-llms-txt.ts --live), so the edge entry crawlers hit is filled in at
// least the region this runs from. It fails if either file is not a full 200.
//
// Vercel does not report deploys to GitHub for this repo (no deployments or
// commit statuses), so --wait-for-deploy watches the Next.js build id in the
// blog's HTML and waits until it changes.

import { LATEST_ARTICLES_HEADING, LLMS_ARTICLES_URL, LLMS_TXT_URL, SITE_URL, BASE_PATH } from "../lib/llms-txt";

const BLOG_URL = `${SITE_URL}${BASE_PATH}`;
const WAIT_FOR_DEPLOY_MS = Number(process.env.WARM_WAIT_MINUTES ?? 25) * 60 * 1000;
const POLL_MS = 20 * 1000;
/** Above the route's maxDuration (60s). */
const REQUEST_TIMEOUT_MS = 90 * 1000;
const HEADERS = { "User-Agent": "keploy-blog-llms-warm" };

async function buildId(): Promise<string | null> {
  try {
    const res = await fetch(BLOG_URL, { headers: HEADERS, signal: AbortSignal.timeout(30000) });
    const m = (await res.text()).match(/"buildId":"([^"]+)"/);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

async function waitForDeploy(): Promise<void> {
  const before = await buildId();
  if (!before) {
    console.warn(`[llms-warm] No build id in ${BLOG_URL}; warming without waiting for the deploy.`);
    return;
  }
  console.log(`[llms-warm] Live build ${before}; waiting up to ${WAIT_FOR_DEPLOY_MS / 60000} min for the new deploy.`);
  const until = Date.now() + WAIT_FOR_DEPLOY_MS;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, POLL_MS));
    const now = await buildId();
    if (now && now !== before) {
      console.log(`[llms-warm] New build ${now} is live.`);
      return;
    }
  }
  // No new build: Vercel may have skipped this commit. Warming still checks
  // the live route.
  console.warn(`::warning title=llms.txt warm::No new deploy seen within ${WAIT_FOR_DEPLOY_MS / 60000} min; warming the current one.`);
}

async function warm(url: string, mustInclude: string, problems: string[]): Promise<void> {
  const started = Date.now();
  try {
    const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    const text = await res.text();
    const ms = Date.now() - started;
    const cache = res.headers.get("x-vercel-cache") ?? "-";
    const fallback = res.headers.get("x-llms-fallback");
    console.log(`[llms-warm] ${url}: HTTP ${res.status}, ${text.length} bytes, ${ms}ms, edge ${cache}${fallback ? `, fallback ${fallback}` : ""}`);
    if (res.status !== 200) problems.push(`${url} answered HTTP ${res.status}: ${text.slice(0, 200)}`);
    else if (fallback) problems.push(`${url} served the ${fallback} fallback: WordPress failed`);
    else if (!text.includes(mustInclude)) problems.push(`${url} does not contain "${mustInclude.trim()}"`);
  } catch (error: any) {
    problems.push(`${url} failed after ${Date.now() - started}ms: ${error?.message ?? error}`);
  }
}

async function main() {
  if (process.argv.includes("--wait-for-deploy")) await waitForDeploy();
  const problems: string[] = [];
  // One after the other: the second is answered from the instance's
  // in-memory index instead of asking WordPress again.
  await warm(LLMS_TXT_URL, `\n${LATEST_ARTICLES_HEADING}\n`, problems);
  await warm(LLMS_ARTICLES_URL, "# Keploy Blog: every article", problems);
  if (problems.length) {
    console.error(`[llms-warm] ${problems.length} problem(s):`);
    for (const p of problems) console.error(`  - ${p}`);
    process.exitCode = 1;
    return;
  }
  console.log("[llms-warm] OK: both files answered in full.");
}

main().catch((error) => {
  console.error("[llms-warm] Failed:", error);
  process.exitCode = 1;
});
