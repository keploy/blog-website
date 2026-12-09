/**
 * Unit tests and static wiring guard for WordPress post embed sanitization.
 * Run via: `npm run test:unit`
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parseFragment } from "parse5";
import {
  buildYouTubeNoCookieEmbedUrl,
  buildYouTubeWatchUrl,
  extractYouTubeEmbedInfo,
  isValidYouTubeVideoId,
  mountYouTubeEmbed,
  sanitizePostEmbeds,
} from "../../lib/sanitize-post-embeds";
import {
  runEmbedSmokeChecks,
  validatePlaywrightWorkflowWiring,
  validatePostBodyEmbedWiring,
} from "../../scripts/validate-post-embeds";

test("rewrites www.youtube.com/embed iframe to click-to-play card with zero iframes", () => {
  const input =
    '<p>Watch this guide:</p>' +
    '<iframe width="560" height="315" src="https://www.youtube.com/embed/PUgwmeYPKR4" title="Redo Shortcut Guide" frameborder="0" allowfullscreen></iframe>' +
    '<p>After video.</p>';

  const out = sanitizePostEmbeds(input);

  assert.equal(/<iframe\b/i.test(out), false, "initial HTML must contain zero <iframe> tags");
  assert.equal(/<\/iframe>/i.test(out), false, "initial HTML must contain zero closing </iframe> tags");
  assert.match(out, /data-keploy-yt-embed="PUgwmeYPKR4"/);
  assert.match(out, /data-keploy-yt-card="PUgwmeYPKR4"/);
  assert.match(out, /Play video/);
  assert.match(
    out,
    /<a\b[^>]*href="https:\/\/www\.youtube\.com\/watch\?v=PUgwmeYPKR4"[^>]*target="_blank"[^>]*rel="noopener noreferrer"[^>]*>Watch on YouTube<\/a>/,
  );
  assert.match(out, /youtube-nocookie\.com/);
  assert.match(out, /<p>Watch this guide:<\/p>/);
  assert.match(out, /<p>After video\.<\/p>/);
});

test("handles youtube-nocookie.com, youtu.be, m.youtube.com, protocol-relative URLs, and query params", () => {
  const cases = [
    {
      name: "youtube-nocookie.com",
      html: '<iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"></iframe>',
      expectedId: "PUgwmeYPKR4",
      expectedStart: null,
    },
    {
      name: "bare youtube-nocookie.com",
      html: '<iframe src="https://youtube-nocookie.com/embed/PUgwmeYPKR4"></iframe>',
      expectedId: "PUgwmeYPKR4",
      expectedStart: null,
    },
    {
      name: "youtu.be",
      html: '<iframe src="https://youtu.be/PUgwmeYPKR4?si=abc123&amp;t=45"></iframe>',
      expectedId: "PUgwmeYPKR4",
      expectedStart: "45",
    },
    {
      name: "m.youtube.com watch URL",
      html: '<iframe src="https://m.youtube.com/watch?v=PUgwmeYPKR4&t=1m30s"></iframe>',
      expectedId: "PUgwmeYPKR4",
      expectedStart: "90",
    },
    {
      name: "protocol-relative //www.youtube.com/embed with si and start",
      html: '<iframe src="//www.youtube.com/embed/PUgwmeYPKR4?si=xyz987&amp;start=30"></iframe>',
      expectedId: "PUgwmeYPKR4",
      expectedStart: "30",
    },
    {
      name: "single-quoted multiline attributes with encoded ampersand",
      html: `<IFRAME
        width='560'
        height='315'
        title='A > B "quoted" title'
        src='https://youtube.com/embed/PUgwmeYPKR4?si=123&#038;start=30'
        allowfullscreen
      >
        Fallback text
      </IFRAME>`,
      expectedId: "PUgwmeYPKR4",
      expectedStart: "30",
    },
  ];

  for (const tc of cases) {
    const out = sanitizePostEmbeds(tc.html);
    assert.equal(/<iframe\b/i.test(out), false, `${tc.name}: must have 0 iframes`);
    assert.match(out, new RegExp(`data-keploy-yt-embed="${tc.expectedId}"`), tc.name);
    assert.match(
      out,
      new RegExp(`href="https://www\\.youtube\\.com/watch\\?v=${tc.expectedId}"`),
      tc.name,
    );
    if (tc.expectedStart) {
      assert.match(out, new RegExp(`data-keploy-yt-start="${tc.expectedStart}"`), tc.name);
    }
  }
});

test("escapes malicious iframe title attributes without breaking markup", () => {
  const input =
    '<iframe src="https://www.youtube.com/embed/PUgwmeYPKR4" title=\'Bad" onclick="alert(1)<script>\'></iframe>';
  const out = sanitizePostEmbeds(input);

  assert.equal(/<iframe\b/i.test(out), false);
  assert.match(out, /data-keploy-yt-embed="PUgwmeYPKR4"/);
  assert.match(out, /data-keploy-yt-title="Bad&quot; onclick=&quot;alert\(1\)/);
  assert.match(out, /&lt;script&gt;/);

  // Verify in parsed HTML5 DOM that no <script> element or onclick attribute exists
  const frag = parseFragment(out, { scriptingEnabled: true });
  const elements: any[] = [];
  const walk = (n: any) => {
    if (n && n.tagName) elements.push(n);
    if (n && Array.isArray(n.childNodes)) {
      for (const c of n.childNodes) walk(c);
    }
  };
  walk(frag);
  assert.equal(
    elements.some((el) => el.tagName === "script" || el.tagName === "iframe"),
    false,
    "parsed output must contain zero <script> or <iframe> elements",
  );
  assert.equal(
    elements.some((el) =>
      (el.attrs || []).some((a: { name: string }) => a.name.toLowerCase() === "onclick"),
    ),
    false,
    "parsed output must contain zero onclick attributes",
  );
});

test("rewrites CodePen and arbitrary third-party iframes to safe external links", () => {
  const input =
    '<p>Demo:</p>' +
    '<iframe height="300" src="https://codepen.io/keploy/embed/demo-pen?default-tab=html%2Cresult" loading="lazy"></iframe>' +
    '<iframe src="https://example.org/widget?a=1&amp;b=2"></iframe>' +
    '<p>End.</p>';

  const out = sanitizePostEmbeds(input);

  assert.equal(/<iframe\b/i.test(out), false);
  assert.match(
    out,
    /<a\b[^>]*href="https:\/\/codepen\.io\/keploy\/embed\/demo-pen\?default-tab=html%2Cresult"[^>]*target="_blank"[^>]*rel="noopener noreferrer"[^>]*>Open embedded content<\/a>/,
  );
  assert.match(
    out,
    /<a\b[^>]*href="https:\/\/example\.org\/widget\?a=1&amp;b=2"[^>]*target="_blank"[^>]*rel="noopener noreferrer"[^>]*>Open embedded content<\/a>/,
  );
  assert.match(out, /<p>Demo:<\/p>/);
  assert.match(out, /<p>End\.<\/p>/);
});

test("strips javascript:, data:, vbscript:, empty, srcdoc, and malformed iframe sources safely", () => {
  const maliciousCases = [
    '<iframe src="javascript:alert(1)"></iframe>',
    '<iframe src="  JaVaScRiPt:alert(document.cookie)"></iframe>',
    '<iframe src="data:text/html,<script>alert(1)</script>"></iframe>',
    '<iframe src="vbscript:msgbox(1)"></iframe>',
    '<iframe srcdoc="<script>alert(1)</script>"></iframe>',
    '<iframe src="not a valid url :::"></iframe>',
    '<iframe src=""></iframe>',
    '<iframe></iframe>',
    '<iframe src="https://www.youtube.com/embed/bad-id-too-short-or-long-123456"></iframe>',
  ];

  for (const html of maliciousCases) {
    const out = sanitizePostEmbeds(`<p>Keep</p>${html}<p>Still here</p>`);
    assert.equal(/<iframe\b/i.test(out), false, `must remove iframe for: ${html}`);
    assert.equal(/javascript:/i.test(out), false, `must not emit javascript: for: ${html}`);
    assert.equal(/data:text\/html/i.test(out), false, `must not emit data: for: ${html}`);
    assert.equal(/vbscript:/i.test(out), false, `must not emit vbscript: for: ${html}`);
    assert.equal(/data-keploy-yt-embed=/i.test(out), false, `must not emit YouTube trigger for: ${html}`);
    assert.match(out, /<p>Keep<\/p>/);
    assert.match(out, /<p>Still here<\/p>/);
  }
});

test("rejects spoofed YouTube hostnames and invalid video IDs", () => {
  assert.equal(extractYouTubeEmbedInfo("https://youtube.com.evil.com/embed/PUgwmeYPKR4"), null);
  assert.equal(extractYouTubeEmbedInfo("https://notyoutube.com/embed/PUgwmeYPKR4"), null);
  assert.equal(extractYouTubeEmbedInfo("https://user:pass@www.youtube.com/embed/PUgwmeYPKR4"), null);
  assert.equal(extractYouTubeEmbedInfo("https://www.youtube.com/embed/../../etc/passwd"), null);
  assert.equal(extractYouTubeEmbedInfo("https://www.youtube.com/embed/short"), null);
  assert.equal(isValidYouTubeVideoId("PUgwmeYPKR4"), true);
  assert.equal(isValidYouTubeVideoId("PUgwmeYPKR4?x=1"), false);
  assert.equal(isValidYouTubeVideoId("short"), false);
  assert.equal(buildYouTubeNoCookieEmbedUrl("invalid!id"), null);
  assert.equal(buildYouTubeWatchUrl("invalid!id"), null);
  assert.equal(
    buildYouTubeNoCookieEmbedUrl("PUgwmeYPKR4"),
    "https://www.youtube-nocookie.com/embed/PUgwmeYPKR4?autoplay=1&rel=0",
  );
  assert.equal(
    buildYouTubeNoCookieEmbedUrl("PUgwmeYPKR4", "30"),
    "https://www.youtube-nocookie.com/embed/PUgwmeYPKR4?autoplay=1&rel=0&start=30",
  );
  assert.equal(
    buildYouTubeNoCookieEmbedUrl("PUgwmeYPKR4", "30&foo=bar"),
    "https://www.youtube-nocookie.com/embed/PUgwmeYPKR4?autoplay=1&rel=0",
  );
});

test("preserves content between multiple iframes and rewrites unclosed iframes safely", () => {
  const input =
    '<iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>' +
    '<h2>Middle Heading</h2><p>Important paragraph</p>' +
    '<iframe src="https://codepen.io/keploy/embed/demo"></iframe>';

  const out = sanitizePostEmbeds(input);

  assert.equal(/<iframe\b/i.test(out), false);
  assert.match(out, /<h2>Middle Heading<\/h2><p>Important paragraph<\/p>/);
  assert.match(out, /data-keploy-yt-embed="PUgwmeYPKR4"/);
  assert.match(out, /href="https:\/\/codepen\.io\/keploy\/embed\/demo"/);

  const unclosed =
    '<p>Before</p><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4" />fallback';
  const outUnclosed = sanitizePostEmbeds(unclosed);
  assert.equal(/<iframe\b/i.test(outUnclosed), false);
  assert.match(outUnclosed, /<p>Before<\/p>/);
  assert.match(outUnclosed, /data-keploy-yt-embed="PUgwmeYPKR4"/);
});

test("preserves non-iframe HTML (paragraphs, headings, code blocks, comments) intact", () => {
  const input =
    '<!-- wp:paragraph -->' +
    '<h2>Introduction</h2>' +
    '<p>Use <code>&lt;iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"&gt;</code> in examples.</p>' +
    '<pre><code class="language-html">&lt;iframe src="https://example.com"&gt;&lt;/iframe&gt;</code></pre>' +
    '<p><a href="https://keploy.io/docs">Docs</a></p>' +
    '<!-- /wp:paragraph -->';

  assert.equal(sanitizePostEmbeds(input), input);
});

test("mountYouTubeEmbed builds a youtube-nocookie iframe only for valid video IDs", () => {
  const created: Record<string, unknown>[] = [];
  const replacedWith: unknown[][] = [];
  const addedClasses: string[] = [];

  const card = {
    replaceChildren: (...nodes: unknown[]) => {
      replacedWith.push(nodes);
    },
    classList: {
      add: (cls: string) => {
        addedClasses.push(cls);
      },
    },
  };

  const makeTrigger = (attrs: Record<string, string>) =>
    ({
      getAttribute: (name: string) => attrs[name] ?? null,
      closest: (selector: string) => (selector === "[data-keploy-yt-card]" ? card : null),
      parentElement: card,
      ownerDocument: {
        createElement: (tag: string) => {
          const el: Record<string, unknown> = { tagName: tag.toUpperCase() };
          created.push(el);
          return el;
        },
      },
    }) as unknown as HTMLElement;

  const invalidResult = mountYouTubeEmbed(makeTrigger({ "data-keploy-yt-embed": "bad/id" }));
  assert.equal(invalidResult, null);
  assert.equal(created.length, 0);

  const iframe = mountYouTubeEmbed(
    makeTrigger({
      "data-keploy-yt-embed": "PUgwmeYPKR4",
      "data-keploy-yt-start": "30",
      "data-keploy-yt-title": "Redo Guide",
    }),
  ) as unknown as Record<string, unknown>;

  assert.ok(iframe);
  assert.equal(
    iframe.src,
    "https://www.youtube-nocookie.com/embed/PUgwmeYPKR4?autoplay=1&rel=0&start=30",
  );
  assert.equal(iframe.title, "Redo Guide");
  assert.equal(iframe.allowFullscreen, true);
  assert.equal(iframe.referrerPolicy, "strict-origin-when-cross-origin");
  assert.equal(replacedWith.length, 1);
  assert.deepEqual(addedClasses, ["keploy-yt-embed-active"]);
});

test("falls back to safe external link for non-video YouTube URLs and supports data-src / unquoted src", () => {
  const playlist =
    '<iframe src="https://www.youtube.com/embed/videoseries?list=PL123456"></iframe>';
  const playlistOut = sanitizePostEmbeds(playlist);
  assert.equal(/<iframe\b/i.test(playlistOut), false);
  assert.equal(/data-keploy-yt-embed=/i.test(playlistOut), false);
  assert.match(
    playlistOut,
    /<a\b[^>]*href="https:\/\/www\.youtube\.com\/embed\/videoseries\?list=PL123456"[^>]*target="_blank"[^>]*rel="noopener noreferrer"[^>]*>Open embedded content<\/a>/,
  );

  const lazyYt =
    '<iframe src="about:blank" data-src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>';
  const lazyOut = sanitizePostEmbeds(lazyYt);
  assert.equal(/<iframe\b/i.test(lazyOut), false);
  assert.match(lazyOut, /data-keploy-yt-embed="PUgwmeYPKR4"/);

  const unquoted =
    '<iframe src=https://www.youtube.com/embed/PUgwmeYPKR4></iframe>';
  const unquotedOut = sanitizePostEmbeds(unquoted);
  assert.equal(/<iframe\b/i.test(unquotedOut), false);
  assert.match(unquotedOut, /data-keploy-yt-embed="PUgwmeYPKR4"/);
});

test("blocks HTML5 abrupt and --!> comment-splitting iframe bypasses", () => {
  const cases = [
    {
      name: "abrupt <!-->",
      html: '<!--><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe><!-- -->',
    },
    {
      name: "abrupt <!--->",
      html: '<!---><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe><!-- -->',
    },
    {
      name: "--!> comment close before Gutenberg closing comment",
      html: '<!-- wp:html --!><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe><!-- /wp:html -->',
    },
  ];

  for (const tc of cases) {
    const out = sanitizePostEmbeds(tc.html);
    assert.equal(/<iframe\b/i.test(out), false, `${tc.name}: must rewrite iframe`);
    assert.match(out, /data-keploy-yt-embed="PUgwmeYPKR4"/, tc.name);
  }
});

test("handles unpaired quotes and apostrophes in iframe attributes without bypass or prose loss", () => {
  const apostropheInUnquoted =
    '<iframe title=Keploy\'s src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>';
  const outUnquoted = sanitizePostEmbeds(apostropheInUnquoted);
  assert.equal(/<iframe\b/i.test(outUnquoted), false, "unquoted apostrophe: must remove raw iframe");
  assert.match(outUnquoted, /data-keploy-yt-embed="PUgwmeYPKR4"/, "unquoted apostrophe: must rewrite YouTube embed");
  assert.match(outUnquoted, /data-keploy-yt-title="Keploy(?:'|&#39;)s"/, "unquoted apostrophe: must preserve full unquoted title");

  const malformedDoubleQuote =
    '<iframe title="unclosed src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe><p>Keep trailing prose.</p>';
  const outMalformed = sanitizePostEmbeds(malformedDoubleQuote);
  assert.equal(/<iframe\b/i.test(outMalformed), false, "malformed quote: must fail closed with zero raw iframes");
  assert.match(outMalformed, /<p>Keep trailing prose\.<\/p>/, "malformed quote: must preserve trailing prose");

  const apostropheWithFollowingProse =
    '<iframe title=Keploy\'s src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe><p>Don\'t miss this paragraph.</p>';
  const outProse = sanitizePostEmbeds(apostropheWithFollowingProse);
  assert.equal(/<iframe\b/i.test(outProse), false, "unquoted apostrophe + prose: must remove raw iframe");
  assert.match(outProse, /data-keploy-yt-embed="PUgwmeYPKR4"/, "unquoted apostrophe + prose: must rewrite YouTube embed");
  assert.match(
    outProse,
    /<p>Don't miss this paragraph\.<\/p>/,
    "unquoted apostrophe + prose: must preserve following paragraph containing apostrophe",
  );
});

test("tokenizes attributes sequentially so src= inside other attributes cannot hijack src", () => {
  const html =
    '<iframe title="Check src=\'https://evil.example/phish\'" src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>';
  const out = sanitizePostEmbeds(html);

  assert.equal(/<iframe\b/i.test(out), false);
  assert.equal(/href="https:\/\/evil\.example/i.test(out), false, "must not emit phish link");
  assert.match(out, /data-keploy-yt-embed="PUgwmeYPKR4"/, "must use real src attribute");

  const slashAttr = '<iframe/src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>';
  const outSlash = sanitizePostEmbeds(slashAttr);
  assert.equal(/<iframe\b/i.test(outSlash), false);
  assert.match(outSlash, /data-keploy-yt-embed="PUgwmeYPKR4"/);

  const dupSrc =
    '<iframe src="https://www.youtube.com/embed/PUgwmeYPKR4" src="https://evil.example/second"></iframe>';
  const outDup = sanitizePostEmbeds(dupSrc);
  assert.equal(/<iframe\b/i.test(outDup), false);
  assert.match(outDup, /data-keploy-yt-embed="PUgwmeYPKR4"/);
  assert.equal(/evil\.example/i.test(outDup), false);
});

test("rejects non-safe-integer start seconds in extractYouTubeEmbedInfo", () => {
  const info = extractYouTubeEmbedInfo(
    "https://www.youtube.com/embed/PUgwmeYPKR4?start=9999999999999999999999",
  );
  assert.deepEqual(info, { videoId: "PUgwmeYPKR4" });

  const infoHms = extractYouTubeEmbedInfo(
    "https://www.youtube.com/embed/PUgwmeYPKR4?t=9999999999999999999h",
  );
  assert.deepEqual(infoHms, { videoId: "PUgwmeYPKR4" });
});

test("static guard verifies playwright workflow invokes validate:embeds and test:unit", () => {
  const workflowPath = path.resolve(__dirname, "../../.github/workflows/playwright.yml");
  const workflowYaml = fs.readFileSync(workflowPath, "utf8");

  assert.deepEqual(validatePlaywrightWorkflowWiring(workflowYaml), []);

  const withoutValidateEmbeds = workflowYaml.replace(
    /^\s*run:\s*npm\s+run\s+validate:embeds\b.*$/m,
    "        run: echo skipped",
  );
  assert.notEqual(withoutValidateEmbeds, workflowYaml);
  assert.ok(
    validatePlaywrightWorkflowWiring(withoutValidateEmbeds).length > 0,
    "guard must reject workflow missing npm run validate:embeds",
  );
});

test("does not treat <!-- inside tag attributes, rawtext/RCDATA/script elements, or bogus comments as comment openers", () => {
  const bypassCases = [
    {
      name: "<!-- inside double-quoted div attribute",
      html: '<div title="<!--">Intro</div><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    },
    {
      name: "<!-- inside attribute followed by Gutenberg closing comment",
      html: '<p data-note="<!--">Intro</p><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe><!-- /wp:paragraph -->',
    },
    {
      name: "<!-- inside style rawtext element",
      html: '<style>.note::after { content: "<!--"; }</style><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    },
    {
      name: "<!-- inside script element",
      html: '<script>const x = "<!--";</script><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    },
    {
      name: "<!-- inside textarea RCDATA element",
      html: '<textarea><!--</textarea><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    },
    {
      name: "<!-- inside HTML5 bogus comment <!<!--x>",
      html: '<!<!--x><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe><!-- -->',
    },
    {
      name: "<!-- inside HTML5 processing instruction bogus comment <?<!--x>",
      html: '<?<!--x><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    },
    {
      name: "<!-- inside HTML5 malformed end-tag bogus comment </<!--x>",
      html: '</<!--x><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    },
  ];

  for (const tc of bypassCases) {
    const out = sanitizePostEmbeds(tc.html);
    assert.equal(/<iframe\b/i.test(out), false, `${tc.name}: must rewrite iframe`);
    assert.match(out, /data-keploy-yt-embed="PUgwmeYPKR4"/, tc.name);
  }
});

test("preserves <iframe...> text inside quoted attributes of other tags without breakout", () => {
  const html =
    '<div id="holder" data-snippet="<iframe src=\'https://www.youtube.com/embed/PUgwmeYPKR4\'></iframe>">Safe text</div>';
  const out = sanitizePostEmbeds(html);

  assert.equal(out, html);
  assert.equal(/data-keploy-yt-embed=/i.test(out), false);
});

test("still sanitizes iframes inside noscript and template elements and avoids double entity decoding", () => {
  const noscriptHtml =
    '<noscript><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe></noscript>';
  const outNoscript = sanitizePostEmbeds(noscriptHtml);
  assert.equal(/<iframe\b/i.test(outNoscript), false);
  assert.match(outNoscript, /data-keploy-yt-embed="PUgwmeYPKR4"/);
  assert.equal(
    /&lt;span\b/i.test(outNoscript),
    false,
    "noscript placeholder HTML must not be double-escaped",
  );

  const templateHtml =
    '<template><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe></template>';
  const outTemplate = sanitizePostEmbeds(templateHtml);
  assert.equal(/<iframe\b/i.test(outTemplate), false);
  assert.match(outTemplate, /data-keploy-yt-embed="PUgwmeYPKR4"/);

  const doubleEncoded =
    '<iframe src="https://example.org/embed?a=1&amp;amp;b=2"></iframe>';
  const outDouble = sanitizePostEmbeds(doubleEncoded);
  assert.match(
    outDouble,
    /href="https:\/\/example\.org\/embed\?a=1&amp;amp;b=2"/,
    "must not double-decode HTML entities in src",
  );
});

test("handles leading '=' in attribute names on start and end tags without iframe breakout", () => {
  const cases = [
    {
      name: "leading '=' before quote on start tag",
      html: `<div ="><iframe src='https://www.youtube.com/embed/PUgwmeYPKR4'></iframe>">`,
    },
    {
      name: "leading '=' immediately after quoted attribute value",
      html: `<div a="1"="><iframe src='https://www.youtube.com/embed/PUgwmeYPKR4'></iframe>">`,
    },
    {
      name: "leading '=' before quote on end tag",
      html: `</div ="><iframe src='https://www.youtube.com/embed/PUgwmeYPKR4'></iframe>">`,
    },
  ];

  for (const tc of cases) {
    const out = sanitizePostEmbeds(tc.html);
    assert.equal(/<iframe\b/i.test(out), false, `${tc.name}: must rewrite iframe`);
    assert.match(out, /data-keploy-yt-embed="PUgwmeYPKR4"/, tc.name);
  }
});

test("handles HTML5 script double-escaped state, svg/math foreign content & CDATA, and noscript rawtext", () => {
  const cases = [
    {
      name: "script double-escaped state",
      html: '<script><!-- <script> </script><!-- </script><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    },
    {
      name: "uppercase script double-escaped state",
      html: '<SCRIPT><!-- <ScRiPt> </sCrIpT><!-- </SCRIPT><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    },
    {
      name: "svg title HTML integration point",
      html: '<svg><title><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe></title></svg>',
    },
    {
      name: "svg self-closing style element",
      html: '<svg><style/></svg><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    },
    {
      name: "svg self-closing script element",
      html: '<svg><script/></svg><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    },
    {
      name: "svg style closed by parent </svg>",
      html: '<svg><style></svg><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    },
    {
      name: "svg CDATA containing > and <!--",
      html: '<svg><![CDATA[> <!-- ]]></svg><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    },
    {
      name: "noscript containing unclosed <!-- before </noscript>",
      html: '<noscript><!--</noscript><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    },
    {
      name: "math self-closing style element",
      html: '<math><style/></math><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    },
    {
      name: "svg self-closing plaintext element",
      html: '<svg><plaintext/></svg><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    },
  ];

  for (const tc of cases) {
    const out = sanitizePostEmbeds(tc.html);
    assert.equal(/<iframe\b/i.test(out), false, `${tc.name}: must rewrite iframe`);
    assert.match(out, /data-keploy-yt-embed="PUgwmeYPKR4"/, tc.name);
  }
});

test("prevents noscript mXSS breakout, JS-off scripting differentials, and form/math roundtrip mXSS with idempotence", () => {
  const HTML_NS = "http://www.w3.org/1999/xhtml";
  const countHtmlIframes = (markup: string, scriptingEnabled: boolean): number => {
    const frag = parseFragment(markup, { scriptingEnabled });
    let count = 0;
    const walk = (node: any) => {
      if (!node) return;
      if (node.tagName === "iframe" && node.namespaceURI === HTML_NS) count++;
      if (node.tagName === "template" && node.namespaceURI === HTML_NS && node.content) {
        walk(node.content);
      }
      if (Array.isArray(node.childNodes)) {
        for (const c of node.childNodes) walk(c);
      }
    };
    walk(frag);
    return count;
  };

  const mxssCases = [
    {
      name: "noscript decoded attribute entity breakout",
      html: `<noscript><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe><p title="&lt;/noscript&gt;&lt;iframe src='https://www.youtube.com/embed/PUgwmeYPKR4'&gt;&lt;/iframe&gt;"></p></noscript>`,
    },
    {
      name: "noscript stripped-iframe trigger attribute breakout",
      html: `<noscript><iframe src="javascript:alert(1)"></iframe><img alt="&lt;/noscript&gt;&lt;iframe src='https://www.youtube.com/embed/PUgwmeYPKR4'&gt;&lt;/iframe&gt;"></noscript>`,
    },
    {
      name: "noscript mixed-case attribute breakout",
      html: `<noscript><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe><p title="&lt;/NoScRiPt&gt;&lt;iframe src='https://www.youtube.com/embed/PUgwmeYPKR4'&gt;&lt;/iframe&gt;"></p></noscript>`,
    },
    {
      name: "noscript breakout inside svg title integration point",
      html: `<svg><title><noscript><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe><p title="&lt;/noscript&gt;&lt;iframe src='https://www.youtube.com/embed/PUgwmeYPKR4'&gt;&lt;/iframe&gt;"></p></noscript></title></svg>`,
    },
    {
      name: "form/math/mtext/mglyph/style roundtrip mXSS",
      html: `<iframe src="https://example.org/a"></iframe><form><math><mtext></form><form><mglyph><style></math><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>`,
    },
    {
      name: "noscript JS-off attribute comment differential",
      html: `<noscript><a title="</noscript><!--"></a><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe><!-- -->`,
    },
    {
      name: "noscript JS-off style comment differential",
      html: `<noscript><style></noscript><!--</style><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe><!-- -->`,
    },
    {
      name: "noscript JS-off textarea comment differential",
      html: `<noscript><textarea></noscript><!--</textarea><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe><!-- -->`,
    },
    {
      name: "noscript JS-off plaintext differential",
      html: `<noscript><a title="</noscript><plaintext>"></a><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>`,
    },
  ];

  for (const tc of mxssCases) {
    const out = sanitizePostEmbeds(tc.html);
    assert.equal(countHtmlIframes(out, true), 0, `${tc.name}: JS-on must have 0 iframes`);
    assert.equal(countHtmlIframes(out, false), 0, `${tc.name}: JS-off must have 0 iframes`);
    assert.equal(sanitizePostEmbeds(out), out, `${tc.name}: must be idempotent`);
  }
});

test("converges across multiple fixed-point passes for combined JS-off noscript and form/math mXSS", () => {
  const HTML_NS = "http://www.w3.org/1999/xhtml";
  const countHtmlIframes = (markup: string, scriptingEnabled: boolean): number => {
    const frag = parseFragment(markup, { scriptingEnabled });
    let count = 0;
    const walk = (node: any) => {
      if (!node) return;
      if (node.tagName === "iframe" && node.namespaceURI === HTML_NS) count++;
      if (node.tagName === "template" && node.namespaceURI === HTML_NS && node.content) {
        walk(node.content);
      }
      if (Array.isArray(node.childNodes)) {
        for (const c of node.childNodes) walk(c);
      }
    };
    walk(frag);
    return count;
  };

  const multiPassPayload =
    '<noscript><a title="</noscript><!--"></a>' +
    '<iframe src="https://example.org/a"></iframe>' +
    '<form><math><mtext></form><form><mglyph><style></math>' +
    '<iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe><!-- -->';

  const out = sanitizePostEmbeds(multiPassPayload);
  assert.equal(countHtmlIframes(out, true), 0, "JS-on must have 0 iframes");
  assert.equal(countHtmlIframes(out, false), 0, "JS-off must have 0 iframes");
  assert.equal(sanitizePostEmbeds(out), out, "output must be idempotent");
  assert.equal(/&lt;\/?iframe\b/i.test(out), false, "must converge via rewrite, not fail-closed escaping");
  assert.ok(
    out.includes('data-keploy-yt-embed="PUgwmeYPKR4"'),
    "must rewrite second-pass YouTube embed into click-to-play card",
  );
});

test("static guard verifies components/post-body.tsx routes HTML through sanitizePostEmbeds before dangerouslySetInnerHTML", () => {
  const postBodyPath = path.resolve(__dirname, "../../components/post-body.tsx");
  const source = fs.readFileSync(postBodyPath, "utf8");

  assert.deepEqual(validatePostBodyEmbedWiring(source), []);
  assert.deepEqual(runEmbedSmokeChecks(), []);

  // Negative check: guard must fail if sanitizePostEmbeds import is missing
  const missingImport = source.replace(
    'import { sanitizePostEmbeds, mountYouTubeEmbed } from "../lib/sanitize-post-embeds";',
    'import { mountYouTubeEmbed } from "../lib/sanitize-post-embeds";',
  );
  assert.notEqual(missingImport, source);
  assert.ok(
    validatePostBodyEmbedWiring(missingImport).length > 0,
    "guard must reject post-body.tsx missing sanitizePostEmbeds import",
  );

  // Negative check: guard must fail if sanitizePostEmbeds call is removed
  const unguarded = source.replace(/sanitizePostEmbeds\s*\(/g, "identity(");
  const errors = validatePostBodyEmbedWiring(unguarded);
  assert.ok(errors.length > 0, "guard must reject post-body.tsx without sanitizePostEmbeds()");

  // Negative check: guard must fail if replacedContent has no non-empty sanitized return
  const noNonEmptyReturn = source.replace(
    "return initialReplacedContent;",
    "",
  );
  assert.notEqual(noNonEmptyReturn, source);
  assert.ok(
    validatePostBodyEmbedWiring(noNonEmptyReturn).length > 0,
    "guard must reject replacedContent without a non-empty sanitized return",
  );

  // Negative check: guard must fail if an early nested if-return bypasses sanitizePostEmbeds
  const earlyIfReturn = source.replace(
    "initialReplacedContent = sanitizePostEmbeds(initialReplacedContent);",
    "if (content) return initialReplacedContent;\n    initialReplacedContent = sanitizePostEmbeds(initialReplacedContent);",
  );
  assert.notEqual(earlyIfReturn, source);
  assert.ok(
    validatePostBodyEmbedWiring(earlyIfReturn).length > 0,
    "guard must reject nested early return of unsanitized HTML",
  );

  // Negative check: guard must fail on compound assignment (+=) after sanitizePostEmbeds
  const plusEqualsOverwrite = source.replace(
    "initialReplacedContent = sanitizePostEmbeds(initialReplacedContent);",
    "initialReplacedContent = sanitizePostEmbeds(initialReplacedContent);\n    initialReplacedContent += content;",
  );
  assert.notEqual(plusEqualsOverwrite, source);
  assert.ok(
    validatePostBodyEmbedWiring(plusEqualsOverwrite).length > 0,
    "guard must reject += mutation after sanitizePostEmbeds()",
  );

  // Negative check: guard must fail on nested if-block reassignment after sanitizePostEmbeds
  const nestedIfOverwrite = source.replace(
    "initialReplacedContent = sanitizePostEmbeds(initialReplacedContent);",
    "initialReplacedContent = sanitizePostEmbeds(initialReplacedContent);\n    if (content) { initialReplacedContent = content; }",
  );
  assert.notEqual(nestedIfOverwrite, source);
  assert.ok(
    validatePostBodyEmbedWiring(nestedIfOverwrite).length > 0,
    "guard must reject nested if-block reassignment after sanitizePostEmbeds()",
  );

  // Negative check: guard must fail if a local declaration shadows sanitizePostEmbeds
  const localShadow = source.replace(
    "initialReplacedContent = sanitizePostEmbeds(initialReplacedContent);",
    "const sanitizePostEmbeds = (s: string) => s;\n    initialReplacedContent = sanitizePostEmbeds(initialReplacedContent);",
  );
  assert.notEqual(localShadow, source);
  assert.ok(
    validatePostBodyEmbedWiring(localShadow).length > 0,
    "guard must reject local shadowing of sanitizePostEmbeds",
  );

  // Negative check: guard must fail if sanitizePostEmbeds return value is discarded
  const discarded = source.replace(
    "initialReplacedContent = sanitizePostEmbeds(initialReplacedContent);",
    "sanitizePostEmbeds(initialReplacedContent);",
  );
  assert.notEqual(discarded, source);
  assert.ok(
    validatePostBodyEmbedWiring(discarded).length > 0,
    "guard must reject discarded sanitizePostEmbeds() return value",
  );

  // Negative check: guard must fail if sanitizePostEmbeds line is commented out
  const commentedOut = source.replace(
    "initialReplacedContent = sanitizePostEmbeds(initialReplacedContent);",
    "// initialReplacedContent = sanitizePostEmbeds(initialReplacedContent);",
  );
  assert.notEqual(commentedOut, source);
  assert.ok(
    validatePostBodyEmbedWiring(commentedOut).length > 0,
    "guard must reject commented-out sanitizePostEmbeds() assignment",
  );

  // Negative check: guard must fail if sanitizePostEmbeds line is inside a block comment
  const blockCommented = source.replace(
    "initialReplacedContent = sanitizePostEmbeds(initialReplacedContent);",
    "/* initialReplacedContent = sanitizePostEmbeds(initialReplacedContent); */",
  );
  assert.notEqual(blockCommented, source);
  assert.ok(
    validatePostBodyEmbedWiring(blockCommented).length > 0,
    "guard must reject block-commented sanitizePostEmbeds() assignment",
  );

  // Negative check: guard must fail if sanitizePostEmbeds call appears only inside a string literal
  const stringLiteralSpoof = source.replace(
    "initialReplacedContent = sanitizePostEmbeds(initialReplacedContent);",
    'const _unusedNote = "initialReplacedContent = sanitizePostEmbeds(initialReplacedContent);";',
  );
  assert.notEqual(stringLiteralSpoof, source);
  assert.ok(
    validatePostBodyEmbedWiring(stringLiteralSpoof).length > 0,
    "guard must reject sanitizePostEmbeds() inside a string literal",
  );

  // Negative check: guard must fail if sanitizePostEmbeds call appears only inside a template literal
  const templateLiteralSpoof = source.replace(
    "initialReplacedContent = sanitizePostEmbeds(initialReplacedContent);",
    "const _unusedNote = `initialReplacedContent = sanitizePostEmbeds(initialReplacedContent);`;",
  );
  assert.notEqual(templateLiteralSpoof, source);
  assert.ok(
    validatePostBodyEmbedWiring(templateLiteralSpoof).length > 0,
    "guard must reject sanitizePostEmbeds() inside a template literal",
  );

  // Negative check: guard must fail if sanitizePostEmbeds result is assigned to an unused variable
  const unusedBinding = source.replace(
    "initialReplacedContent = sanitizePostEmbeds(initialReplacedContent);",
    "const unusedSanitized = sanitizePostEmbeds(initialReplacedContent);",
  );
  assert.notEqual(unusedBinding, source);
  assert.ok(
    validatePostBodyEmbedWiring(unusedBinding).length > 0,
    "guard must reject sanitizePostEmbeds() assigned to an unreturned variable",
  );

  // Negative check: guard must fail if an indirect dangerouslySetInnerHTML={obj} is added
  const indirect = source.replace(
    "dangerouslySetInnerHTML={{ __html: beforeAndBlock }}",
    "dangerouslySetInnerHTML={rawHtmlObj}",
  );
  assert.notEqual(indirect, source);
  assert.ok(
    validatePostBodyEmbedWiring(indirect).length > 0,
    "guard must reject indirect dangerouslySetInnerHTML expression",
  );

  // Positive check: $-prefixed identifier in replacedContent return is escaped safely
  const dollarVar = source
    .replace(
      "initialReplacedContent = sanitizePostEmbeds(initialReplacedContent);",
      "const $sanitizedHtml = sanitizePostEmbeds(initialReplacedContent);",
    )
    .replace("return initialReplacedContent;", "return $sanitizedHtml;");
  assert.notEqual(dollarVar, source);
  assert.deepEqual(
    validatePostBodyEmbedWiring(dollarVar),
    [],
    "guard must support $-prefixed returned identifier names",
  );
});
