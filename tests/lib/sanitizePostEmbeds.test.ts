/**
 * Unit tests and static wiring guard for WordPress post embed sanitization.
 * Run via: `npm run test:unit`
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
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
  assert.equal(/<script>/i.test(out), false);
  assert.equal(/\bonclick\s*=\s*["']/i.test(out), false);
  assert.match(out, /Bad&quot; onclick=&quot;alert\(1\)&lt;script&gt;/);
  assert.match(out, /data-keploy-yt-embed="PUgwmeYPKR4"/);
});

test("rewrites CodePen and arbitrary third-party iframes to safe external links", () => {
  const input =
    '<p>Demo:</p>' +
    '<iframe height="300" src="https://codepen.io/keploy/embed/demo-pen?default-tab=html%2Cresult" loading="lazy"></iframe>' +
    '<iframe src="https://example.org/widget?a=1&amp;b=2" />' +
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

test("does not swallow content between a self-closing or unclosed iframe and a later iframe", () => {
  const input =
    '<iframe src="https://www.youtube.com/embed/PUgwmeYPKR4" />' +
    '<h2>Middle Heading</h2><p>Important paragraph</p>' +
    '<iframe src="https://codepen.io/keploy/embed/demo"></iframe>';

  const out = sanitizePostEmbeds(input);

  assert.equal(/<iframe\b/i.test(out), false);
  assert.match(out, /<h2>Middle Heading<\/h2><p>Important paragraph<\/p>/);
  assert.match(out, /data-keploy-yt-embed="PUgwmeYPKR4"/);
  assert.match(out, /href="https:\/\/codepen\.io\/keploy\/embed\/demo"/);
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

test("static guard verifies components/post-body.tsx routes HTML through sanitizePostEmbeds before dangerouslySetInnerHTML", () => {
  const postBodyPath = path.resolve(__dirname, "../../components/post-body.tsx");
  const source = fs.readFileSync(postBodyPath, "utf8");

  assert.deepEqual(validatePostBodyEmbedWiring(source), []);
  assert.deepEqual(runEmbedSmokeChecks(), []);

  // Negative check: guard must fail if sanitizePostEmbeds call is removed
  const unguarded = source.replace(/sanitizePostEmbeds\s*\(/g, "identity(");
  const errors = validatePostBodyEmbedWiring(unguarded);
  assert.ok(errors.length > 0, "guard must reject post-body.tsx without sanitizePostEmbeds()");
});
