/**
 * Unit tests and static wiring guard for WordPress post embed sanitization.
 * Run via: `npm run test:unit`
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { defaultTreeAdapter, html as parse5Html, parseFragment } from "parse5";
import {
  buildYouTubeNoCookieEmbedUrl,
  buildYouTubeWatchUrl,
  extractYouTubeEmbedInfo,
  isValidYouTubeVideoId,
  mountYouTubeEmbed,
  sanitizePostEmbeds,
} from "../../lib/sanitize-post-embeds";
import {
  EMBED_SANITIZER_FIXTURES,
  buildOrphanEndTagFuzzPayloads,
  runCrittersEmbedSmokeChecks,
  runEmbedSmokeChecks,
  validateCspHeaders,
  validatePackageBuildWiring,
  validatePlaywrightWorkflowWiring,
  validatePostBodyEmbedWiring,
  validateRepoHtmlSinks,
  validateSourceFileHtmlSinks,
} from "../../scripts/validate-post-embeds";
import {
  validateBuiltEmbeds,
  validateBuiltHtmlContent,
} from "../../scripts/validate-built-embeds.mjs";

// eslint-disable-next-line @typescript-eslint/no-var-requires
const CrittersModule: any = require("critters");
const Critters = CrittersModule.default || CrittersModule;

const HTML_NS = parse5Html.NS.HTML;
const EMBED_TAGS = new Set(["iframe", "object", "embed"]);

function parseDivFragment(markup: string, scriptingEnabled: boolean) {
  const divContext = defaultTreeAdapter.createElement("div", HTML_NS, []);
  return parseFragment(divContext, markup, { scriptingEnabled });
}

function countHtmlEmbeds(markup: string, scriptingEnabled: boolean): number {
  const frag = parseDivFragment(markup, scriptingEnabled);
  let count = 0;
  const walk = (node: any) => {
    if (!node) return;
    if (EMBED_TAGS.has(node.tagName) && node.namespaceURI === HTML_NS) count++;
    if (node.tagName === "template" && node.namespaceURI === HTML_NS && node.content) {
      walk(node.content);
    }
    if (Array.isArray(node.childNodes)) {
      for (const c of node.childNodes) walk(c);
    }
  };
  walk(frag);
  return count;
}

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

test("mountYouTubeEmbed builds a youtube-nocookie iframe only for valid video IDs and moves focus to it", () => {
  const created: Record<string, unknown>[] = [];
  const callOrder: string[] = [];
  const replacedWith: unknown[][] = [];
  const addedClasses: string[] = [];

  const card = {
    replaceChildren: (...nodes: unknown[]) => {
      callOrder.push("replaceChildren");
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
          const el: Record<string, unknown> = {
            tagName: tag.toUpperCase(),
            focus: () => {
              callOrder.push("focus");
            },
          };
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
  assert.equal(iframe.tabIndex, -1);
  assert.equal(replacedWith.length, 1);
  assert.deepEqual(addedClasses, ["keploy-yt-embed-active"]);
  assert.deepEqual(
    callOrder,
    ["replaceChildren", "focus"],
    "must attach iframe before focusing it",
  );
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

  assert.equal(/<\/?(?:iframe|object|embed)\b/i.test(out), false, "output invariant must escape raw embed tags");
  assert.equal(/data-keploy-yt-embed=/i.test(out), false);
  assert.equal(sanitizePostEmbeds(out), out, "output must be idempotent");

  // Parsed DOM attribute value remains intact without breaking out into a card.
  const frag = parseDivFragment(out, true);
  const holder = (frag.childNodes as any[]).find((n) => n.tagName === "div");
  assert.ok(holder, "must preserve holder div");
  const snippetAttr = (holder.attrs || []).find((a: { name: string }) => a.name === "data-snippet");
  assert.equal(
    snippetAttr?.value,
    "<iframe src='https://www.youtube.com/embed/PUgwmeYPKR4'></iframe>",
  );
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
    "dangerouslySetInnerHTML={{ __html: sanitizePostEmbeds(beforeAndBlock) }}",
    "dangerouslySetInnerHTML={rawHtmlObj}",
  );
  assert.notEqual(indirect, source);
  assert.ok(
    validatePostBodyEmbedWiring(indirect).length > 0,
    "guard must reject indirect dangerouslySetInnerHTML expression",
  );

  // Negative check: guard must reject unsanitized split slices at dangerouslySetInnerHTML sinks
  const unsanitizedBeforeAndBlock = source.replace(
    "dangerouslySetInnerHTML={{ __html: sanitizePostEmbeds(beforeAndBlock) }}",
    "dangerouslySetInnerHTML={{ __html: beforeAndBlock }}",
  );
  assert.notEqual(unsanitizedBeforeAndBlock, source);
  assert.ok(
    validatePostBodyEmbedWiring(unsanitizedBeforeAndBlock).length > 0,
    "guard must reject unsanitized beforeAndBlock at dangerouslySetInnerHTML sink",
  );

  const unsanitizedInjectInline = source.replace(
    "dangerouslySetInnerHTML={{ __html: sanitizePostEmbeds(injectInline(html)) }}",
    "dangerouslySetInnerHTML={{ __html: injectInline(html) }}",
  );
  assert.notEqual(unsanitizedInjectInline, source);
  assert.ok(
    validatePostBodyEmbedWiring(unsanitizedInjectInline).length > 0,
    "guard must reject unsanitized injectInline(html) at dangerouslySetInnerHTML sink",
  );

  const regexSplitAtSink = source.replace(
    "dangerouslySetInnerHTML={{ __html: sanitizePostEmbeds(injectInline(html)) }}",
    "dangerouslySetInnerHTML={{ __html: sanitizePostEmbeds(html).split('<pre>')[0] }}",
  );
  assert.notEqual(regexSplitAtSink, source);
  assert.ok(
    validatePostBodyEmbedWiring(regexSplitAtSink).length > 0,
    "guard must reject post-sanitization .split() at dangerouslySetInnerHTML sink",
  );

  const sliceAtSink = source.replace(
    "dangerouslySetInnerHTML={{ __html: sanitizePostEmbeds(injectInline(html)) }}",
    "dangerouslySetInnerHTML={{ __html: sanitizePostEmbeds(html).slice(0, 100) }}",
  );
  assert.notEqual(sliceAtSink, source);
  assert.ok(
    validatePostBodyEmbedWiring(sliceAtSink).length > 0,
    "guard must reject post-sanitization .slice() at dangerouslySetInnerHTML sink",
  );

  const replaceAtSink = source.replace(
    "dangerouslySetInnerHTML={{ __html: sanitizePostEmbeds(injectInline(html)) }}",
    "dangerouslySetInnerHTML={{ __html: sanitizePostEmbeds(html).replace(/x/g, 'y') }}",
  );
  assert.notEqual(replaceAtSink, source);
  assert.ok(
    validatePostBodyEmbedWiring(replaceAtSink).length > 0,
    "guard must reject post-sanitization .replace() at dangerouslySetInnerHTML sink",
  );

  const outsideHelperSink = `${source}\nfunction Helper({ raw }: { raw: string }) { return <div dangerouslySetInnerHTML={{ __html: raw }} />; }\n`;
  assert.ok(
    validatePostBodyEmbedWiring(outsideHelperSink).length > 0,
    "guard must reject unsanitized dangerouslySetInnerHTML outside PostBody",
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

test("parses in <div> fragment context so leading table/column/frame tags cannot hide embeds", () => {
  const YT = "https://www.youtube.com/embed/PUgwmeYPKR4";
  const cases = [
    { name: "leading <col>", html: `<col><iframe src="${YT}"></iframe><p>Post body.</p>` },
    { name: "text before <col>", html: `Intro text <col><iframe src="${YT}"></iframe><p>Post body.</p>` },
    { name: "comment before <col>", html: `<!-- wp:html --><col><iframe src="${YT}"></iframe><p>Post body.</p>` },
    { name: "uppercase <COL> with attrs", html: `<COL SPAN=2><IFRAME TITLE=x SRC=${YT}></IFRAME>` },
    { name: "leading <td>", html: `<td><iframe src="${YT}"></iframe><p>Cell</p>` },
    { name: "leading <tr>", html: `<tr><iframe src="${YT}"></iframe><p>Row</p>` },
    { name: "leading <caption>", html: `<caption><iframe src="${YT}"></iframe><p>Cap</p>` },
    { name: "leading <colgroup>", html: `<colgroup><iframe src="${YT}"></iframe><p>Grp</p>` },
    { name: "leading <thead>", html: `<thead><iframe src="${YT}"></iframe>` },
    { name: "leading <tbody>", html: `<tbody><iframe src="${YT}"></iframe>` },
    { name: "leading <tfoot>", html: `<tfoot><iframe src="${YT}"></iframe>` },
    { name: "leading <th>", html: `<th><iframe src="${YT}"></iframe>` },
    { name: "leading <frame>", html: `<frame><iframe src="${YT}"></iframe>` },
    { name: "leading <col> inside <noscript>", html: `<noscript><col><iframe src="${YT}"></iframe></noscript>` },
  ];

  for (const tc of cases) {
    const out = sanitizePostEmbeds(tc.html);
    assert.equal(countHtmlEmbeds(out, true), 0, `${tc.name}: JS-on <div> DOM must have 0 embeds`);
    assert.equal(countHtmlEmbeds(out, false), 0, `${tc.name}: JS-off <div> DOM must have 0 embeds`);
    assert.match(out, /data-keploy-yt-embed="PUgwmeYPKR4"/, `${tc.name}: must rewrite YouTube embed`);
    assert.equal(sanitizePostEmbeds(out), out, `${tc.name}: must be idempotent`);
  }
});

test("re-sanitizing regex-split PostBody chunks prevents <pre>-in-comment, textarea, and attribute breakout", () => {
  const YT = "https://www.youtube.com/embed/PUgwmeYPKR4";
  const splitPayloads = [
    {
      name: "<pre> inside HTML comment",
      html: `<p>Before.</p><!-- old <pre>x</pre> <iframe src="${YT}"></iframe> --><p>After.</p>`,
    },
    {
      name: "<pre> inside <textarea>",
      html: `<textarea><pre>x</pre><iframe src="${YT}"></iframe></textarea><p>After.</p>`,
    },
    {
      name: "<pre> inside attribute value",
      html: `<p><a title="<pre>x</pre><iframe src='${YT}'></iframe>">t</a></p><p>After.</p>`,
    },
    {
      name: "<pre> inside comment before <object>",
      html: `<p>Before.</p><!-- <pre>x</pre> <object data="${YT}" type="text/html"></object> --><p>After.</p>`,
    },
    {
      name: "<pre> inside textarea before <embed>",
      html: `<textarea><pre>x</pre><embed src="${YT}" type="text/html"></textarea>`,
    },
  ];

  for (const tc of splitPayloads) {
    const whole = sanitizePostEmbeds(tc.html);
    const parts = whole.split(/(<pre[\s\S]*?<\/pre>)/gm);
    assert.ok(parts.length > 1, `${tc.name}: payload must trigger PostBody <pre> split`);

    for (const part of parts) {
      if (/<pre[\s\S]*?<\/pre>/.test(part)) continue;
      const sinkSafe = sanitizePostEmbeds(part);
      assert.equal(
        countHtmlEmbeds(sinkSafe, true),
        0,
        `${tc.name}: JS-on chunk must have 0 raw embeds`,
      );
      assert.equal(
        countHtmlEmbeds(sinkSafe, false),
        0,
        `${tc.name}: JS-off chunk must have 0 raw embeds`,
      );
    }
  }
});

test("rewrites <object> and <embed> elements with the same YouTube/link/strip policy as <iframe>", () => {
  const YT = "https://www.youtube.com/embed/PUgwmeYPKR4";

  const ytObject = `<p>Obj:</p><object data="${YT}" type="text/html" width="560" height="315" title="Object Demo"></object>`;
  const outYtObject = sanitizePostEmbeds(ytObject);
  assert.equal(countHtmlEmbeds(outYtObject, true), 0);
  assert.equal(countHtmlEmbeds(outYtObject, false), 0);
  assert.match(outYtObject, /data-keploy-yt-embed="PUgwmeYPKR4"/);
  assert.match(outYtObject, /data-keploy-yt-title="Object Demo"/);

  const ytEmbed = `<p>Emb:</p><embed src="${YT}" type="text/html" width="560" height="315">`;
  const outYtEmbed = sanitizePostEmbeds(ytEmbed);
  assert.equal(countHtmlEmbeds(outYtEmbed, true), 0);
  assert.equal(countHtmlEmbeds(outYtEmbed, false), 0);
  assert.match(outYtEmbed, /data-keploy-yt-embed="PUgwmeYPKR4"/);

  const legacyParamObj = `<object width="560" height="315"><param name="movie" value="https://www.youtube.com/v/PUgwmeYPKR4"></param><embed src="https://www.youtube.com/v/PUgwmeYPKR4"></object>`;
  const outLegacyObj = sanitizePostEmbeds(legacyParamObj);
  assert.equal(countHtmlEmbeds(outLegacyObj, true), 0);
  assert.equal(countHtmlEmbeds(outLegacyObj, false), 0);
  assert.match(outLegacyObj, /data-keploy-yt-embed="PUgwmeYPKR4"/);

  const codepenObj = `<object data="https://codepen.io/keploy/embed/demo" type="text/html"></object>`;
  const outCodepenObj = sanitizePostEmbeds(codepenObj);
  assert.equal(countHtmlEmbeds(outCodepenObj, true), 0);
  assert.match(
    outCodepenObj,
    /<a\b[^>]*href="https:\/\/codepen\.io\/keploy\/embed\/demo"[^>]*target="_blank"[^>]*rel="noopener noreferrer"[^>]*>Open embedded content<\/a>/,
  );

  const codepenEmbed = `<embed src="https://codepen.io/keploy/embed/demo" type="text/html">`;
  const outCodepenEmbed = sanitizePostEmbeds(codepenEmbed);
  assert.equal(countHtmlEmbeds(outCodepenEmbed, true), 0);
  assert.match(
    outCodepenEmbed,
    /<a\b[^>]*href="https:\/\/codepen\.io\/keploy\/embed\/demo"[^>]*target="_blank"[^>]*rel="noopener noreferrer"[^>]*>Open embedded content<\/a>/,
  );

  const unsafeCases = [
    `<object data="javascript:alert(1)"></object>`,
    `<object data="javascript:alert(1)"><param name="movie" value="https://www.youtube.com/v/PUgwmeYPKR4"></object>`,
    `<object data="data:text/html,<script>alert(1)</script>"></object>`,
    `<object></object>`,
    `<embed src="javascript:alert(1)">`,
    `<embed src="vbscript:msgbox(1)">`,
    `<embed src="data:image/svg+xml,<svg/>">`,
    `<embed>`,
  ];
  for (const unsafe of unsafeCases) {
    const out = sanitizePostEmbeds(`<p>Keep</p>${unsafe}<p>End</p>`);
    assert.equal(countHtmlEmbeds(out, true), 0, `unsafe must strip: ${unsafe}`);
    assert.equal(countHtmlEmbeds(out, false), 0, `unsafe JS-off must strip: ${unsafe}`);
    assert.equal(/javascript:|vbscript:|data:text\/html/i.test(out), false, `no unsafe URI: ${unsafe}`);
    assert.equal(/data-keploy-yt-embed=/i.test(out), false, `no fallback to param on unsafe data: ${unsafe}`);
    assert.match(out, /<p>Keep<\/p>/);
    assert.match(out, /<p>End<\/p>/);
  }

  const contextCases = [
    `<col><object data="${YT}" type="text/html"></object>`,
    `<col><embed src="${YT}" type="text/html">`,
    `<noscript><object data="${YT}"></object></noscript>`,
    `<template><embed src="${YT}"></template>`,
    `<svg><foreignObject><object data="${YT}"></object></foreignObject></svg>`,
  ];
  for (const html of contextCases) {
    const out = sanitizePostEmbeds(html);
    assert.equal(countHtmlEmbeds(out, true), 0, `JS-on 0 embeds for: ${html}`);
    assert.equal(countHtmlEmbeds(out, false), 0, `JS-off 0 embeds for: ${html}`);
    assert.equal(sanitizePostEmbeds(out), out, `idempotent for: ${html}`);
  }
});

test("CSP headers in next.config.js and vercel.json set object-src 'none' and restrict YouTube frame-src to youtube-nocookie", () => {
  const nextConfigPath = path.resolve(__dirname, "../../next.config.js");
  const vercelJsonPath = path.resolve(__dirname, "../../vercel.json");
  const nextConfig = fs.readFileSync(nextConfigPath, "utf8");
  const vercelJson = fs.readFileSync(vercelJsonPath, "utf8");

  assert.deepEqual(validateCspHeaders(nextConfig, vercelJson), []);

  const withoutObjectSrc = nextConfig.replace(/object-src\s+'none';/i, "");
  assert.notEqual(withoutObjectSrc, nextConfig);
  assert.ok(
    validateCspHeaders(withoutObjectSrc, vercelJson).length > 0,
    "CSP guard must reject next.config.js missing object-src 'none'",
  );

  const readdedYoutubeNext = nextConfig.replace(
    /(frame-src[^;]*?)(https:\/\/www\.youtube-nocookie\.com)/,
    "$1https://www.youtube.com $2",
  );
  assert.notEqual(readdedYoutubeNext, nextConfig);
  assert.ok(
    validateCspHeaders(readdedYoutubeNext, vercelJson).length > 0,
    "CSP guard must reject www.youtube.com in next.config.js frame-src",
  );

  const withoutVercelObjectSrc = vercelJson.replace(/object-src\s+'none';/i, "");
  assert.notEqual(withoutVercelObjectSrc, vercelJson);
  assert.ok(
    validateCspHeaders(nextConfig, withoutVercelObjectSrc).length > 0,
    "CSP guard must reject vercel.json missing object-src 'none'",
  );

  const readdedYoutubeVercel = vercelJson.replace(
    /(frame-src[^;]*?)(https:\/\/www\.youtube-nocookie\.com)/,
    "$1https://*.youtube.com $2",
  );
  assert.notEqual(readdedYoutubeVercel, vercelJson);
  assert.ok(
    validateCspHeaders(nextConfig, readdedYoutubeVercel).length > 0,
    "CSP guard must reject *.youtube.com in vercel.json frame-src",
  );
});

test("YouTube Play button CSS colors meet WCAG 2.1 AA contrast ratio (>= 4.5:1)", () => {
  const cssPath = path.resolve(__dirname, "../../components/post-body.module.css");
  const css = fs.readFileSync(cssPath, "utf8");

  const hexToRelativeLuminance = (hex: string): number => {
    const clean = hex.replace("#", "").trim();
    assert.equal(clean.length, 6, `expected 6-digit hex color, got ${hex}`);
    const channels = [0, 2, 4].map((offset) => {
      const srgb = parseInt(clean.slice(offset, offset + 2), 16) / 255;
      return srgb <= 0.04045 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  };

  const contrastRatio = (hexA: string, hexB: string): number => {
    const l1 = hexToRelativeLuminance(hexA);
    const l2 = hexToRelativeLuminance(hexB);
    const lighter = Math.max(l1, l2);
    const darker = Math.min(l1, l2);
    return (lighter + 0.05) / (darker + 0.05);
  };

  const playBlock = css.match(/\.keploy-yt-embed-play\)\s*\{([\s\S]*?)\}/);
  assert.ok(playBlock, "must find .keploy-yt-embed-play CSS rule");
  const bgMatch = playBlock[1].match(/background-color:\s*(#[0-9a-fA-F]{6})\b/);
  const fgMatch = playBlock[1].match(/(?:^|[\s;])color:\s*(#[0-9a-fA-F]{6})\b/);
  assert.ok(bgMatch && fgMatch, "must declare hex background-color and color on Play button");

  const defaultRatio = contrastRatio(fgMatch[1], bgMatch[1]);
  assert.ok(
    defaultRatio >= 4.5,
    `Play button contrast (${fgMatch[1]} on ${bgMatch[1]}) must be >= 4.5:1, got ${defaultRatio.toFixed(2)}:1`,
  );

  const hoverBlock = css.match(/\.keploy-yt-embed-play:hover\)\s*\{([\s\S]*?)\}/);
  assert.ok(hoverBlock, "must find .keploy-yt-embed-play:hover CSS rule");
  const hoverBgMatch = hoverBlock[1].match(/background-color:\s*(#[0-9a-fA-F]{6})\b/);
  assert.ok(hoverBgMatch, "must declare hex background-color on Play button hover");

  const hoverRatio = contrastRatio(fgMatch[1], hoverBgMatch[1]);
  assert.ok(
    hoverRatio >= 4.5,
    `Play button hover contrast (${fgMatch[1]} on ${hoverBgMatch[1]}) must be >= 4.5:1, got ${hoverRatio.toFixed(2)}:1`,
  );
});

test("neutralizes </noscript> inside rewritten noscript subtrees so arbitrary markup cannot break out", () => {
  const xssBreakout =
    '<noscript><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>' +
    '<p title="&lt;/noscript&gt;&lt;img src=x onerror=alert(1)&gt;"></p></noscript>';
  const outXss = sanitizePostEmbeds(xssBreakout);

  assert.equal(countHtmlEmbeds(outXss, true), 0);
  assert.equal(countHtmlEmbeds(outXss, false), 0);
  assert.equal(sanitizePostEmbeds(outXss), outXss);

  // In JS-on parsing, <noscript> contents remain inert rawtext — neither <img>
  // nor onerror nor any extra elements may break out into the live DOM.
  const jsOnFrag = parseDivFragment(outXss, true);
  const topElements: any[] = [];
  const collect = (node: any) => {
    if (!node) return;
    if (node.tagName) topElements.push(node);
    if (Array.isArray(node.childNodes)) {
      for (const c of node.childNodes) collect(c);
    }
  };
  collect(jsOnFrag);

  assert.equal(
    topElements.some((el) => el.tagName === "img"),
    false,
    "decoded </noscript> attribute must never break out an <img> element into JS-on DOM",
  );
  assert.equal(
    topElements.some((el) =>
      (el.attrs || []).some((a: { name: string }) => a.name.toLowerCase() === "onerror"),
    ),
    false,
    "decoded </noscript> attribute must never expose an onerror attribute",
  );
  assert.equal(
    topElements.some((el) =>
      (el.attrs || []).some((a: { name: string }) => a.name.toLowerCase() === "data-keploy-yt-card"),
    ),
    false,
    "rewritten card inside <noscript> must remain inside <noscript> when JS is enabled",
  );

  // Same check when the attribute payload tries to break out a second iframe:
  const iframeBreakout =
    '<noscript><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>' +
    `<p title="&lt;/noscript&gt;&lt;iframe src='https://www.youtube.com/embed/PUgwmeYPKR4'&gt;&lt;/iframe&gt;"></p></noscript>`;
  const outIframe = sanitizePostEmbeds(iframeBreakout);
  const jsOnIframeEls: any[] = [];
  const collect2 = (node: any) => {
    if (!node) return;
    if (node.tagName) jsOnIframeEls.push(node);
    if (Array.isArray(node.childNodes)) {
      for (const c of node.childNodes) collect2(c);
    }
  };
  collect2(parseDivFragment(outIframe, true));
  assert.equal(
    jsOnIframeEls.some((el) =>
      (el.attrs || []).some((a: { name: string }) => a.name.toLowerCase() === "data-keploy-yt-card"),
    ),
    false,
    "decoded </noscript> iframe payload must not break out and spawn a live card outside <noscript>",
  );
});

test("fails closed by escaping remaining embed tags when adversarial mXSS nesting exceeds pass budget", () => {
  // Each <form><math><mtext></form><form><mglyph><style></math> layer reveals
  // one deeper embed on every parse/serialize roundtrip. 14 chained layers
  // exceed MAX_SANITIZE_PASSES (6 iterations x 2 scripting modes = 12 steps),
  // exercising the output-invariant escape across <iframe>, <object>, and <embed>.
  const layer =
    '<iframe src="https://example.org/layer"></iframe>' +
    "<form><math><mtext></form><form><mglyph><style></math>";
  const tails = [
    {
      name: "iframe tail",
      tail: '<iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
      escapedPattern: /&lt;iframe\b/i,
    },
    {
      name: "object tail",
      tail: '<object data="https://www.youtube.com/embed/PUgwmeYPKR4" type="text/html"></object>',
      escapedPattern: /&lt;object\b/i,
    },
    {
      name: "embed tail",
      tail: '<embed src="https://www.youtube.com/embed/PUgwmeYPKR4" type="text/html">',
      escapedPattern: /&lt;embed\b/i,
    },
  ];

  for (const tc of tails) {
    const out = sanitizePostEmbeds(layer.repeat(14) + tc.tail);
    assert.equal(
      /<\/?(?:iframe|object|embed)\b/i.test(out),
      false,
      `${tc.name}: output must contain zero raw embed tags`,
    );
    assert.equal(countHtmlEmbeds(out, true), 0, `${tc.name}: fail-closed output must have 0 JS-on embeds`);
    assert.equal(countHtmlEmbeds(out, false), 0, `${tc.name}: fail-closed output must have 0 JS-off embeds`);
    assert.equal(sanitizePostEmbeds(out), out, `${tc.name}: fail-closed output must be idempotent`);
    assert.match(out, tc.escapedPattern, `${tc.name}: must escape remaining embed tag`);
  }
});

test("enforces parser-independent output invariant across <select>, rawtext elements, and cross-sink splits", () => {
  const NC = "https://www.youtube-nocookie.com/embed/PUgwmeYPKR4";
  const YT = "https://www.youtube.com/embed/PUgwmeYPKR4";

  const differentialCases = [
    { name: "<select> nocookie iframe", html: `<p>a</p><select><iframe src="${NC}"></iframe></select><p>b</p>` },
    { name: "<select> youtube iframe", html: `<p>a</p><select><iframe src="${YT}"></iframe></select><p>b</p>` },
    { name: "<select><option> iframe", html: `<select><option>x<iframe src="${NC}"></iframe></option></select>` },
    { name: "<select><div> iframe", html: `<select><div><iframe src="${NC}"></iframe></div></select>` },
    { name: "<select> object", html: `<select><object data="${YT}" type="text/html"></object></select>` },
    { name: "<select> embed", html: `<select><embed src="${YT}" type="text/html"></select>` },
    { name: "table td <select> iframe", html: `<table><tr><td><select><iframe src="${NC}"></iframe></select></td></tr></table>` },
    { name: "table <select> iframe", html: `<table><select><iframe src="${NC}"></iframe></select></table>` },
    { name: "<selectedcontent> iframe", html: `<select><button><selectedcontent></selectedcontent></button><option selected>v<iframe src="${NC}"></iframe></option></select>` },
    { name: "textarea closing p differential", html: `<p><textarea></p><iframe src="${NC}"></iframe></textarea></p>` },
    { name: "xmp closing p differential", html: `<p><xmp></p><iframe src="${NC}"></iframe></xmp></p>` },
    { name: "noembed closing p differential", html: `<p><noembed></p><iframe src="${NC}"></iframe></noembed></p>` },
    { name: "noframes closing p differential", html: `<p><noframes></p><iframe src="${NC}"></iframe></noframes></p>` },
    { name: "textarea closing div differential", html: `<textarea></div><iframe src="${NC}"></iframe></textarea>` },
    { name: "textarea object differential", html: `<p><textarea></p><object data="${YT}" type="text/html"></object></textarea></p>` },
    { name: "textarea embed differential", html: `<p><textarea></p><embed src="${YT}" type="text/html"></textarea></p>` },
    { name: "cross-sink textarea pre", html: `<p>a</p><textarea><pre></textarea><!--</pre><!-- </textarea><iframe src="${NC}"></iframe> --><p>b</p>` },
    { name: "cross-sink style pre", html: `<p>a</p><style><pre></style><!--</pre><!-- </style><iframe src="${NC}"></iframe> --><p>b</p>` },
    { name: "cross-sink title pre", html: `<p>a</p><title><pre></title><!--</pre><!-- </title><iframe src="${NC}"></iframe> --><p>b</p>` },
    { name: "cross-sink noscript pre", html: `<p>a</p><noscript><pre></noscript><!--</pre><!-- </noscript><iframe src="${NC}"></iframe> --><p>b</p>` },
    { name: "cross-sink comment pre", html: `<p>a</p><!--<pre>--></pre><textarea>--><iframe src="${NC}"></iframe></textarea><p>b</p>` },
  ];

  for (const tc of differentialCases) {
    const out = sanitizePostEmbeds(tc.html);
    assert.equal(
      /<\/?(?:iframe|object|embed)\b/i.test(out),
      false,
      `${tc.name}: output must contain zero raw embed tag bytes`,
    );
    assert.equal(countHtmlEmbeds(out, true), 0, `${tc.name}: JS-on DOM must have 0 embeds`);
    assert.equal(countHtmlEmbeds(out, false), 0, `${tc.name}: JS-off DOM must have 0 embeds`);
    assert.equal(sanitizePostEmbeds(out), out, `${tc.name}: output must be idempotent`);
  }

  // Entity-encoded embed tags inside rawtext elements (<xmp>, <noembed>,
  // <noframes>, <noscript>) stay inert without raw embed bytes and without
  // corrupting legitimate generic type text like List&lt;Object&gt;.
  const entityRawtextCases = [
    `<xmp>&lt;/xmp&gt;&lt;iframe src="${NC}"&gt;&lt;/iframe&gt;</xmp>`,
    `<noembed>&#60;/noembed&#62;&#60;iframe src="${NC}"&#62;&#60;/iframe&#62;</noembed>`,
    `<noframes>&#x3c;/noframes&#x3e;&#x3c;object data="${YT}"&#x3e;&#x3c;/object&#x3e;</noframes>`,
    `<noscript>&lt;/noscript&gt;&lt;embed src="${YT}"&gt;</noscript>`,
  ];
  for (const html of entityRawtextCases) {
    const out = sanitizePostEmbeds(html);
    assert.equal(/<\/?(?:iframe|object|embed)\b/i.test(out), false);
    assert.equal(countHtmlEmbeds(out, true), 0);
    assert.equal(countHtmlEmbeds(out, false), 0);
    assert.equal(sanitizePostEmbeds(out), out, "entity-rawtext output must be idempotent");
  }

  // Fidelity: <noscript> alongside generic type code must not double-escape
  // List&lt;Object&gt; or Promise&lt;object&gt; into &amp;lt;.
  const genericsWithNoscript =
    '<noscript><img src="a.png"></noscript><code>List&lt;Object&gt;</code> and <code>Promise&lt;object&gt;</code>';
  const outGenerics = sanitizePostEmbeds(genericsWithNoscript);
  assert.equal(outGenerics, genericsWithNoscript);
  assert.equal(/&amp;lt;/i.test(outGenerics), false, "must not double-escape generic type entities");
});

test("enforces case-insensitive output invariant on uppercase and mixed-case raw embed tags", () => {
  const YT = "https://www.youtube.com/embed/PUgwmeYPKR4";
  const cases = [
    {
      name: "uppercase IFRAME inside <select>",
      html: `<select><IFRAME src="${YT}"></IFRAME></select>`,
    },
    {
      name: "uppercase IFRAME inside quoted attribute",
      html: `<div data-snippet="<IFRAME src='${YT}'></IFRAME>">Safe</div>`,
    },
    {
      name: "uppercase IFRAME/OBJECT/EMBED inside HTML comment",
      html: `<!-- <IFRAME src="${YT}"></IFRAME><OBJECT data="${YT}"></OBJECT><EMBED src="${YT}"> -->`,
    },
    {
      name: "mixed-case IfRaMe inside <style>",
      html: `<style>/* <IfRaMe src="${YT}"></iFrAmE> */</style>`,
    },
  ];

  for (const tc of cases) {
    const out = sanitizePostEmbeds(tc.html);
    assert.equal(
      /<\/?(?:iframe|object|embed)\b/i.test(out),
      false,
      `${tc.name}: case-insensitive output invariant must escape raw embed tags`,
    );
    assert.equal(countHtmlEmbeds(out, true), 0, `${tc.name}: JS-on DOM must have 0 embeds`);
    assert.equal(countHtmlEmbeds(out, false), 0, `${tc.name}: JS-off DOM must have 0 embeds`);
    assert.equal(sanitizePostEmbeds(out), out, `${tc.name}: must be idempotent`);
  }
});

test("maintains zero raw embed tags and fixed-point stability through real Critters optimizeCss across all fixtures and orphan end-tag fuzz", async () => {
  const smokeErrors = await runCrittersEmbedSmokeChecks();
  assert.deepEqual(smokeErrors, []);

  const distDir = fs.mkdtempSync(path.join(os.tmpdir(), "keploy-unit-critters-"));
  try {
    fs.mkdirSync(path.join(distDir, "static", "css"), { recursive: true });
    fs.writeFileSync(
      path.join(distDir, "static", "css", "unit.css"),
      "h2{font-weight:700}p{margin:0}.c{color:#222}.unused{color:red}",
    );

    const critters = new Critters({
      ssrMode: true,
      reduceInlineStyles: false,
      path: distDir,
      publicPath: "/blog/_next/",
      preload: "media",
      fonts: false,
      logLevel: "silent",
    });

    const fixtureEntries = Object.entries(EMBED_SANITIZER_FIXTURES);
    assert.ok(
      fixtureEntries.length >= 53,
      `expected at least 53 sanitizer fixtures, got ${fixtureEntries.length}`,
    );

    let inlinedCount = 0;
    for (const [id, input] of fixtureEntries) {
      const out = sanitizePostEmbeds(input);
      assert.equal(
        /<\/?(?:iframe|object|embed)\b/i.test(out),
        false,
        `${id}: sanitizer output must contain zero raw embed tags`,
      );
      assert.equal(sanitizePostEmbeds(out), out, `${id}: sanitizer must be idempotent`);

      const wrap = id.startsWith("sink-title")
        ? ['<h3><a href="/blog/example">', "</a></h3>"]
        : ['<div class="c">', "</div>"];
      const doc =
        '<!DOCTYPE html><html><head><link rel="stylesheet" href="/blog/_next/static/css/unit.css"></head>' +
        `<body><div id="post-body-check">${wrap[0]}${out}${wrap[1]}</div><p>tail</p></body></html>`;
      const processed: string = await critters.process(doc);
      if (/<style>[^<]*font-weight/.test(processed)) {
        inlinedCount++;
      }
      assert.equal(
        /<\/?(?:iframe|object|embed)\b/i.test(processed),
        false,
        `${id}: served HTML after Critters must contain zero raw embed tags`,
      );

      // Fixed-point stability when Critters processes without adding stylesheet CSS
      const fragmentDoc = `${wrap[0]}${out}${wrap[1]}`;
      const critOnce: string = await critters.process(fragmentDoc);
      const critTwice: string = await critters.process(critOnce);
      assert.equal(
        /<\/?(?:iframe|object|embed)\b/i.test(critOnce),
        false,
        `${id}: Critters fragment output must contain zero raw embed tags`,
      );
      assert.equal(critTwice, critOnce, `${id}: Critters(out) must equal out (fixed point)`);
      assert.equal(countHtmlEmbeds(critOnce, true), 0, `${id}: JS-on DOM after Critters must have 0 embeds`);
      assert.equal(countHtmlEmbeds(critOnce, false), 0, `${id}: JS-off DOM after Critters must have 0 embeds`);

      const resanitized = sanitizePostEmbeds(critOnce);
      assert.equal(
        /<\/?(?:iframe|object|embed)\b/i.test(resanitized),
        false,
        `${id}: re-sanitized Critters output must contain zero raw embed tags`,
      );
      if (!/<(?:svg|plaintext)\b/i.test(critOnce)) {
        assert.equal(
          resanitized,
          critOnce,
          `${id}: sanitizePostEmbeds(crittersOut) must equal crittersOut`,
        );
      }
    }

    assert.ok(inlinedCount >= 45, `expected Critters to inline CSS in most fixtures, got ${inlinedCount}`);

    // Explicitly verify fidelity fixture preserves List&lt;Object&gt; after Critters
    const fidelityOut = sanitizePostEmbeds(
      EMBED_SANITIZER_FIXTURES["fidelity-generics-with-noscript"],
    );
    assert.ok(fidelityOut.includes("<code>List&lt;Object&gt;</code>"));
    assert.ok(fidelityOut.includes("<code>Promise&lt;object&gt;</code>"));
    assert.ok(fidelityOut.includes('<noscript><img src="/blog/x.png" alt=""></noscript>'));
    assert.equal(/&amp;lt;/i.test(fidelityOut), false);

    // Deterministic orphan end-tag fuzz matrix through Critters
    const fuzzPayloads = buildOrphanEndTagFuzzPayloads();
    assert.ok(fuzzPayloads.length >= 200, `expected >= 200 fuzz payloads, got ${fuzzPayloads.length}`);
    for (const tc of fuzzPayloads) {
      const out = sanitizePostEmbeds(tc.html);
      assert.equal(
        /<\/?(?:iframe|object|embed)\b/i.test(out),
        false,
        `${tc.id}: sanitizer output must contain zero raw embed tags`,
      );
      const critOut: string = await critters.process(`<div class="c">${out}</div>`);
      assert.equal(
        /<\/?(?:iframe|object|embed)\b/i.test(critOut),
        false,
        `${tc.id}: Critters output must contain zero raw embed tags`,
      );
    }
  } finally {
    fs.rmSync(distDir, { recursive: true, force: true });
  }
});

test("preserves legitimate WordPress anchors, code blocks, comparisons, and inline triggers under unconditional parse5 normalization", () => {
  const samplePost =
    '<h2>Software Testing Basics</h2>' +
    '<p>There is no doubt that having a strong foundation matters when <code>a &lt; b</code> and <code>List&lt;Object&gt;</code> are compared.</p>' +
    '<p>Edge cases specific to your domain — business logic exceptions and <a href="https://keploy.io/docs">Keploy docs</a>.</p>' +
    '<pre><code class="language-ts">const ok = x &lt; y &amp;&amp; y &gt; 0;</code></pre>' +
    '<noscript><img src="/blog/lazy.png" alt="Lazy image"></noscript>';

  const out = sanitizePostEmbeds(samplePost);
  assert.equal(out, samplePost);
  assert.equal(sanitizePostEmbeds(out), out, "normalized legitimate HTML must be idempotent");
});

test("uses aria-label as fallback title for YouTube embeds when title attribute is absent", () => {
  const cases = [
    {
      name: "iframe aria-label",
      html: '<iframe src="https://www.youtube.com/embed/PUgwmeYPKR4" aria-label="Accessible Iframe Demo"></iframe>',
      expected: "Accessible Iframe Demo",
    },
    {
      name: "object aria-label",
      html: '<object data="https://www.youtube.com/embed/PUgwmeYPKR4" aria-label="Accessible Object Demo"></object>',
      expected: "Accessible Object Demo",
    },
    {
      name: "embed aria-label",
      html: '<embed src="https://www.youtube.com/embed/PUgwmeYPKR4" aria-label="Accessible Embed Demo">',
      expected: "Accessible Embed Demo",
    },
  ];

  for (const tc of cases) {
    const out = sanitizePostEmbeds(tc.html);
    assert.match(out, new RegExp(`data-keploy-yt-title="${tc.expected}"`), tc.name);
    assert.match(out, new RegExp(`aria-label="Play video: ${tc.expected}"`), tc.name);
  }
});

test("repo-wide HTML sink guard validates every component and rejects unsanitized dangerouslySetInnerHTML or innerHTML", () => {
  const repoRoot = path.resolve(__dirname, "../..");
  assert.deepEqual(validateRepoHtmlSinks(repoRoot), []);

  // Negative check: unsanitized dangerouslySetInnerHTML in any component (e.g. title/excerpt/bio)
  const unsanitizedHero = `
    import Link from "next/link";
    export default function Sample({ excerpt }: { excerpt: string }) {
      return <div dangerouslySetInnerHTML={{ __html: excerpt }} />;
    }
  `;
  assert.ok(
    validateSourceFileHtmlSinks("components/sample.tsx", unsanitizedHero).length > 0,
    "repo guard must reject unsanitized dangerouslySetInnerHTML in any component",
  );

  // Negative check: unsanitized innerHTML assignment on a div (plain = and compound +=, ||=, ??=)
  const unsanitizedInnerHtml = `
    export function parseBio(html: string) {
      const div = document.createElement("div");
      div.innerHTML = html;
      return div.textContent;
    }
  `;
  assert.ok(
    validateSourceFileHtmlSinks("utils/sample.ts", unsanitizedInnerHtml).length > 0,
    "repo guard must reject unsanitized innerHTML assignment",
  );

  for (const op of ["+=", "||=", "??="]) {
    const compoundInnerHtml = `
      export function appendBio(el: HTMLElement, html: string) {
        el.innerHTML ${op} html;
      }
    `;
    assert.ok(
      validateSourceFileHtmlSinks("utils/sample-compound.ts", compoundInnerHtml).length > 0,
      `repo guard must reject unsanitized compound innerHTML assignment (${op})`,
    );
  }

  // Negative check: <Script> containing dynamic expression or raw embed tag
  const unsafeScript = `
    import Script from "next/script";
    export default function BadScript({ snippet }: { snippet: string }) {
      return <Script id="x" dangerouslySetInnerHTML={{ __html: snippet }} />;
    }
  `;
  assert.ok(
    validateSourceFileHtmlSinks("components/bad-script.tsx", unsafeScript).length > 0,
    "repo guard must reject dynamic <Script> dangerouslySetInnerHTML",
  );

  const rawEmbedInNoscript = `
    export default function BadNoscript() {
      return <noscript dangerouslySetInnerHTML={{ __html: '<iframe src="https://example.com"></iframe>' }} />;
    }
  `;
  assert.ok(
    validateSourceFileHtmlSinks("components/bad-noscript.tsx", rawEmbedInNoscript).length > 0,
    "repo guard must reject raw embed tag inside static <noscript>",
  );

  // Negative check: JSON-LD <script> without safeJsonLdStringify
  const unsafeJsonLd = `
    export default function BadJsonLd({ schema }: { schema: unknown }) {
      return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(schema) }} />;
    }
  `;
  assert.ok(
    validateSourceFileHtmlSinks("components/bad-jsonld.tsx", unsafeJsonLd).length > 0,
    "repo guard must reject JSON-LD <script> without safeJsonLdStringify",
  );

  // Positive check: real component files pass individually
  for (const rel of [
    "components/hero-post.tsx",
    "components/post-card.tsx",
    "components/AuthorHero.tsx",
    "components/author-description.jsx",
    "utils/extractAuthorData.ts",
  ]) {
    const src = fs.readFileSync(path.join(repoRoot, rel), "utf8");
    assert.deepEqual(
      validateSourceFileHtmlSinks(rel, src),
      [],
      `${rel} must pass repo HTML sink validation`,
    );
  }
});

test("built-HTML embed scanner passes on clean Next.js pages and fails on injected raw embed tags", () => {
  const pkgPath = path.resolve(__dirname, "../../package.json");
  const pkgSource = fs.readFileSync(pkgPath, "utf8");
  assert.deepEqual(validatePackageBuildWiring(pkgSource), []);

  const pkgWithoutBuiltCheck = pkgSource.replace(
    '"build": "next build && npm run validate:built-embeds"',
    '"build": "next build"',
  );
  assert.notEqual(pkgWithoutBuiltCheck, pkgSource);
  assert.ok(
    validatePackageBuildWiring(pkgWithoutBuiltCheck).length > 0,
    "package build guard must fail if validate:built-embeds is removed from build script",
  );

  // Pure content checks
  assert.deepEqual(
    validateBuiltHtmlContent(
      "server/pages/community/post.html",
      '<!DOCTYPE html><html><body><button data-keploy-yt-embed="PUgwmeYPKR4">Play video</button>' +
        '<script id="__NEXT_DATA__" type="application/json">{"html":"\\u003ciframe src=\\"x\\"\\u003e"}</script></body></html>',
    ),
    [],
  );

  for (const badTag of [
    '<iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    '<IFRAME src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"></IFRAME>',
    '<object data="https://www.youtube.com/embed/PUgwmeYPKR4"></object>',
    '<embed src="https://www.youtube.com/embed/PUgwmeYPKR4">',
    '</iframe>',
  ]) {
    const errs = validateBuiltHtmlContent(
      "server/pages/community/bad.html",
      `<!DOCTYPE html><html><body>${badTag}</body></html>`,
    );
    assert.ok(errs.length > 0, `built-HTML scanner must fail on injected ${badTag}`);
    assert.match(errs[0], /server\/pages\/community\/bad\.html/);
  }

  // Directory scanner checks
  const tmpNext = fs.mkdtempSync(path.join(os.tmpdir(), "keploy-built-embeds-test-"));
  try {
    // Missing server/pages must fail
    const missingRes = validateBuiltEmbeds(tmpNext);
    assert.ok(missingRes.errors.length > 0, "must fail when server/pages does not exist");

    // Empty server/pages must fail
    const pagesDir = path.join(tmpNext, "server", "pages", "community");
    fs.mkdirSync(pagesDir, { recursive: true });
    const emptyRes = validateBuiltEmbeds(tmpNext);
    assert.ok(emptyRes.errors.length > 0, "must fail when zero .html files exist");

    // Clean pages pass
    fs.writeFileSync(
      path.join(pagesDir, "clean-post.html"),
      '<!DOCTYPE html><html><body><span class="keploy-yt-embed"><button data-keploy-yt-embed="PUgwmeYPKR4">Play</button></span></body></html>',
    );
    const cleanRes = validateBuiltEmbeds(tmpNext);
    assert.equal(cleanRes.filesScanned, 1);
    assert.deepEqual(cleanRes.errors, []);

    // Injected <IFRAME> in nested app/ or pages/ fails with file path
    const injectedPath = path.join(pagesDir, "leaked.html");
    fs.writeFileSync(
      injectedPath,
      '<!DOCTYPE html><html><body><p>a<IFRAME src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"></IFRAME></p></body></html>',
    );
    const leakedRes = validateBuiltEmbeds(tmpNext);
    assert.equal(leakedRes.filesScanned, 2);
    assert.equal(leakedRes.errors.length, 1);
    assert.match(leakedRes.errors[0], /server\/pages\/community\/leaked\.html/);
  } finally {
    fs.rmSync(tmpNext, { recursive: true, force: true });
  }
});
