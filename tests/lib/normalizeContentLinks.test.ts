/**
 * Unit tests for the render-time link normalizer applied to WordPress post
 * bodies. Run via: `npm run test:unit`
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeContentLinks,
  normalizeKeployHref,
  withFinalPostUrls,
  isMangledSlug,
} from "../../lib/normalize-content-links";

const B = "https://keploy.io/blog";

test("strips trailing slashes on blog urls, keeps the fragment", () => {
  assert.equal(
    normalizeKeployHref(`${B}/community/what-is-unit-testing/`),
    `${B}/community/what-is-unit-testing`,
  );
  assert.equal(
    normalizeKeployHref(`${B}/community/what-is-unit-testing/#setup`),
    `${B}/community/what-is-unit-testing#setup`,
  );
  assert.equal(normalizeKeployHref(`${B}/community/`), `${B}/community`);
});

test("collapses doubled slashes and trailing junk in blog paths", () => {
  assert.equal(
    normalizeKeployHref(`${B}/community//what-is-api-contract-testing`),
    `${B}/community/what-is-api-contract-testing`,
  );
  assert.equal(
    normalizeKeployHref(`${B}/community/what-is-ad-hoc-testing://`),
    `${B}/community/what-is-ad-hoc-testing`,
  );
});

test("scheme-less keploy.io hrefs become absolute", () => {
  assert.equal(normalizeKeployHref("keploy.io"), "https://keploy.io/");
  assert.equal(normalizeKeployHref("keploy.io/slack"), "https://keploy.io/slack");
  assert.equal(normalizeKeployHref("http://keploy.io"), "https://keploy.io/");
  assert.equal(normalizeKeployHref("https://www.keploy.io/"), "https://keploy.io/");
});

test("drops utm_source=chatgpt.com and keeps other params", () => {
  assert.equal(
    normalizeKeployHref(`${B}/community/qa-automation-revolutionizing-software-testing?utm_source=chatgpt.com`),
    `${B}/community/qa-automation-revolutionizing-software-testing`,
  );
  assert.equal(
    normalizeKeployHref(`${B}/community/x?utm_source=chatgpt.com&amp;ref=1`),
    `${B}/community/x?ref=1`,
  );
});

test("maps renamed slugs to their final target, following chains", () => {
  assert.equal(
    normalizeKeployHref(`${B}/community/everything-you-need-to-know-about-api-testing`),
    `${B}/community/what-is-api-testing`,
  );
  assert.equal(
    normalizeKeployHref(`${B}/community/gemini-pro-vs-openai-benchmark-ai-for-software-testing`),
    `${B}/technology/gemini-pro-vs-openai-benchmark-ai-for-software-testing`,
  );
  assert.equal(
    normalizeKeployHref(`${B}/technology/mastering-test-coverage-quality-over-quantity-in-software-testing?utm_source=chatgpt.com`),
    `${B}/community/mastering-test-coverage-quality-over-quantity-in-software-testing`,
  );
  assert.equal(
    normalizeKeployHref(`${B}/community/rest-vs-graphql-whats-the-differenc`),
    `${B}/community/rest-vs-graphql-whats-the-difference`,
  );
});

test("leaves clean, non-blog and non-keploy links untouched", () => {
  for (const href of [
    `${B}/community/what-is-unit-testing`,
    "https://keploy.io/docs/server/install/",
    "https://keploy.io/",
    "https://app.keploy.io/",
    "https://example.com/blog/foo/",
    "http://constructor/x",
    "/blog/community/foo",
    "#section",
    "mailto:hello@keploy.io",
    "",
  ]) {
    assert.equal(normalizeKeployHref(href), href, href);
  }
});

test("strips encoded brackets and semicolons from the end of a blog link", () => {
  for (const junk of [";", "%29", "%5D", "%5d", ")%29;"]) {
    assert.equal(
      normalizeKeployHref(`${B}/community/what-is-a-flaky-test${junk}`),
      `${B}/community/what-is-a-flaky-test`,
      junk,
    );
  }
});

test("normalizeContentLinks rewrites only the href of anchor tags", () => {
  const html =
    `<p><a class="x" href="${B}/community//what-is-low-code-and-no-code/">a</a>` +
    `<a data-href="keploy.io" href='keploy.io/slack'>b</a>` +
    `<img src="${B}/community/foo/"><a href="https://github.com/keploy/">c</a></p>`;
  assert.equal(
    normalizeContentLinks(html),
    `<p><a class="x" href="${B}/community/what-is-low-code-and-no-code">a</a>` +
      `<a data-href="keploy.io" href='https://keploy.io/slack'>b</a>` +
      `<img src="${B}/community/foo/"><a href="https://github.com/keploy/">c</a></p>`,
  );
});

test("keeps wordpress-encoded ampersands as query separators", () => {
  assert.equal(
    normalizeKeployHref(`${B}/community/what-is-unit-testing/?utm_source=chatgpt.com&#038;ref=1`),
    `${B}/community/what-is-unit-testing?ref=1`,
  );
});

test("old community and blog hosts go straight to the blog post", () => {
  assert.equal(
    normalizeKeployHref("https://community.keploy.io/soap-vs-rest-choosing-the-right-api-protocol"),
    `${B}/community/soap-vs-rest-choosing-the-right-api-protocol`,
  );
  assert.equal(
    normalizeKeployHref("https://community.keploy.io/access-control-testing?utm_source=hashnode&utm_medium=feed"),
    `${B}/community/access-control-testing-guide`,
  );
  assert.equal(
    normalizeKeployHref("https://community.keploy.io/?isDarkTheme=true&deviceType=desktop"),
    `${B}/community`,
  );
  assert.equal(
    normalizeKeployHref("https://blog.keploy.io/automated-e2e-tests-using-property-based-testing-part-ii"),
    `${B}/technology/automated-e2e-tests-using-property-based-testing-part-ii`,
  );
});

test("docs links skip the docs.keploy.io hop and the missing-slash 302", () => {
  assert.equal(normalizeKeployHref("https://docs.keploy.io/"), "https://keploy.io/docs/");
  assert.equal(normalizeKeployHref("https://docs.keploy.io"), "https://keploy.io/docs/");
  assert.equal(
    normalizeKeployHref("https://docs.keploy.io/docs/server/installation"),
    "https://keploy.io/docs/server/install/",
  );
  assert.equal(
    normalizeKeployHref("https://keploy.io/docs/running-keploy/utg-vscode-extension/"),
    "https://keploy.io/docs/universal-mocker/vscode/",
  );
  assert.equal(
    normalizeKeployHref("https://keploy.io/docs/ci-cd/github#steps"),
    "https://keploy.io/docs/ci-cd/github/#steps",
  );
  assert.equal(
    normalizeKeployHref("https://keploy.io/docs/llms.txt"),
    "https://keploy.io/docs/llms.txt",
  );
});

test("app links get https, landing redirects resolve to the blog post", () => {
  assert.equal(normalizeKeployHref("http://app.keploy.io"), "https://app.keploy.io/");
  assert.equal(normalizeKeployHref("https://app.keploy.io/signin"), "https://app.keploy.io/signin");
  assert.equal(
    normalizeKeployHref("https://keploy.io/what-is-integration-testing"),
    `${B}/community/integration-testing-a-comprehensive-guide`,
  );
  assert.equal(normalizeKeployHref("https://example.com/docs"), "https://example.com/docs");
});

test("old host links that already carry a /blog path keep it", () => {
  assert.equal(
    normalizeKeployHref("https://community.keploy.io/blog/community/soap-vs-rest"),
    `${B}/community/soap-vs-rest`,
  );
  assert.equal(normalizeKeployHref("https://blog.keploy.io/blog"), B);
});

test("old hosts without a scheme, with a port or a query still land on the final url", () => {
  assert.equal(normalizeKeployHref("//community.keploy.io/soap-vs-rest"), `${B}/community/soap-vs-rest`);
  assert.equal(normalizeKeployHref("docs.keploy.io/docs/server/install"), "https://keploy.io/docs/server/install/");
  assert.equal(
    normalizeKeployHref("http://community.keploy.io:8080/soap-vs-rest"),
    `${B}/community/soap-vs-rest`,
  );
  assert.equal(
    normalizeKeployHref("https://docs.keploy.io/docs/server/install?x=1"),
    "https://keploy.io/docs/server/install/",
  );
  assert.equal(normalizeKeployHref("HTTPS://Community.Keploy.io/soap-vs-rest"), `${B}/community/soap-vs-rest`);
  assert.equal(normalizeKeployHref("//cdn.example.com/a.js"), "//cdn.example.com/a.js");
});

test("old host links in img src and srcset are left alone", () => {
  const html =
    '<img src="https://community.keploy.io/wp-content/a.png" srcset="https://blog.keploy.io/b.png 2x">';
  assert.equal(normalizeContentLinks(html), html);
});

test("trailing junk and linkedin trk params are dropped from blog links", () => {
  assert.equal(
    normalizeKeployHref("https://keploy.io/blog/community/what-is-a-flaky-test)"),
    `${B}/community/what-is-a-flaky-test`,
  );
  assert.equal(
    normalizeKeployHref("https://keploy.io/blog/community/best-browser-for-mac-in-2025?trk=article-ssr-frontend-pulse_little-text-block"),
    `${B}/community/best-browser-for-mac-in-2025`,
  );
  assert.equal(normalizeKeployHref("https://keploy.io/blog/community/x?a=b%20c"), "https://keploy.io/blog/community/x?a=b%20c");
});

test("wordpress author archive links point at the blog author page", () => {
  const html =
    '<a href="https://wp.keploy.io/author/sancharini/" rel="author" title="Sancharini Panda" class="author url fn">Sancharini Panda</a>';
  assert.equal(
    normalizeContentLinks(html),
    '<a href="https://keploy.io/blog/authors/sancharini-panda" rel="author" title="Sancharini Panda" class="author url fn">Sancharini Panda</a>',
  );
  const noTitle = '<a href="https://wp.keploy.io/author/sancharini/">x</a>';
  assert.equal(normalizeContentLinks(noTitle), noTitle);
});

test("listings drop redirected duplicates and follow category moves", () => {
  const edge = (slug: string, cat: string) => ({ node: { slug, categories: { edges: [{ node: { name: cat } }] } } });
  const out = withFinalPostUrls([
    edge("what-is-unit-testing", "community"),
    edge("regression-testing-tools-rankings-2025", "community"),
    edge("gemini-pro-vs-openai-benchmark-ai-for-software-testing", "community"),
  ]);
  assert.equal(withFinalPostUrls([{ node: { ppmaAuthorName: "A" } }]).length, 1);
  assert.deepEqual(
    out.map(({ node }) => `${node.categories.edges[0].node.name}/${node.slug}`),
    ["community/what-is-unit-testing", "technology/gemini-pro-vs-openai-benchmark-ai-for-software-testing"],
  );
});

test("stray quotes, empty queries and beehiiv ids are dropped from blog links", () => {
  assert.equal(
    normalizeKeployHref("https://keploy.io/blog/community/ai-testing-tools&quot;"),
    `${B}/community/ai-testing-tools`,
  );
  assert.equal(
    normalizeKeployHref("https://keploy.io/blog/community/why-developers-should-care-about-uat?"),
    `${B}/community/why-developers-should-care-about-uat`,
  );
  assert.equal(
    normalizeKeployHref("https://keploy.io/blog/community/podman-vs-docker?_bhlid=f1bd5de9b95a0e0ee6884ba8ac5eade6c469d061"),
    `${B}/community/podman-vs-docker`,
  );
});

test("only junk-suffixed slugs count as mangled", () => {
  assert.equal(isMangledSlug("what-is-a-flaky-test)", "what-is-a-flaky-test"), true);
  assert.equal(isMangledSlug("guide-to-automated-testing-tools-in-2025%5D", "guide-to-automated-testing-tools-in-2025"), true);
  assert.equal(isMangledSlug("docker-containers**", "docker-containers"), true);
  assert.equal(isMangledSlug("what-is-a-flaky-test;", "what-is-a-flaky-test"), true);
  assert.equal(isMangledSlug("what-is-a-flaky-test", "what-is-a-flaky-test"), false);
  assert.equal(isMangledSlug("getting-started-unit-testing-go", "some-other-post"), false);
  assert.equal(isMangledSlug("unit-testing-in-go", "unit-testing"), false);
});
