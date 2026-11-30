/**
 * Unit tests for post videos: the config, the placement helper, the
 * VideoObject schema and the server HTML of the click-to-load player.
 *
 * Run via: `npm run test:unit`
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { blogVideos, getBlogVideoForSlug, type BlogVideo } from "../../config/blog-videos";
import { findVideoSplit } from "../../lib/blog-video";
import { getBlogPostingSchema, getVideoObjectSchema } from "../../lib/structured-data";
import { lintBlocks } from "../../scripts/validate-schema";

// tsx compiles JSX with the classic runtime here (tsconfig keeps jsx: "preserve" for Next).
(globalThis as Record<string, unknown>).React = React;

const URL_ = "https://keploy.io/blog/technology/x";

const video = (overrides: Partial<BlogVideo> = {}): BlogVideo => ({
  blogSlug: "x",
  youtubeId: "W6kh-TCUQH0",
  title: "API Testing with Keploy",
  description: "Record real API calls and replay them as tests.",
  uploadDate: "2026-11-28T10:00:00+05:30",
  duration: "PT45S",
  thumbnailUrl: "https://i.ytimg.com/vi/W6kh-TCUQH0/hqdefault.jpg",
  ...overrides,
});

const renderPlayer = async (v: BlogVideo) => {
  const { default: BlogVideoPlayer } = await import("../../components/BlogVideo");
  return renderToString(React.createElement(BlogVideoPlayer, { video: v }));
};

test("every configured video is complete and valid", () => {
  const slugs = new Set<string>();
  for (const v of blogVideos) {
    assert.ok(!slugs.has(v.blogSlug), `duplicate video for ${v.blogSlug}`);
    slugs.add(v.blogSlug);
    assert.match(v.youtubeId, /^[\w-]{11}$/, `${v.blogSlug}: youtubeId`);
    assert.ok(v.title.trim(), `${v.blogSlug}: title`);
    assert.ok(v.description.trim(), `${v.blogSlug}: description`);
    assert.match(v.uploadDate, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2})$/, `${v.blogSlug}: uploadDate`);
    assert.ok(!Number.isNaN(Date.parse(v.uploadDate)), `${v.blogSlug}: uploadDate parses`);
    assert.match(v.duration, /^PT(?=\d)(\d+H)?(\d+M)?(\d+S)?$/, `${v.blogSlug}: duration`);
    if (v.thumbnailUrl) {
      const { protocol, hostname } = new URL(v.thumbnailUrl);
      assert.equal(protocol, "https:", `${v.blogSlug}: thumbnailUrl must be https`);
      assert.ok(["i.ytimg.com", "wp.keploy.io", "keploy.io"].includes(hostname), `${v.blogSlug}: thumbnailUrl host ${hostname} is blocked by img-src`);
    }
  }
});

test("getBlogVideoForSlug falls back to the YouTube thumbnail and returns null when unset", () => {
  blogVideos.push({ ...video({ blogSlug: "__test__" }), thumbnailUrl: undefined });
  try {
    assert.equal(
      getBlogVideoForSlug("__test__")?.thumbnailUrl,
      "https://i.ytimg.com/vi/W6kh-TCUQH0/hqdefault.jpg",
    );
    assert.equal(getBlogVideoForSlug("__missing__"), null);
  } finally {
    blogVideos.pop();
  }
});

const fresh = () => ({ seen: 0, stack: [] as string[] });

test("video goes before the second top-level h2", () => {
  const html = "<p>intro</p><h2>One</h2><p>a</p><h2 id=\"two\">Two</h2><p>b</p>";
  const { index } = findVideoSplit(html, fresh());
  assert.equal(html.slice(index!), "<h2 id=\"two\">Two</h2><p>b</p>");
});

test("h2 count carries across chunks", () => {
  const first = findVideoSplit("<p>intro</p><h2>One</h2><p>a</p>", fresh());
  assert.equal(first.index, null);
  assert.equal(first.seen, 1);
  const second = findVideoSplit("<p>more</p><h2>Two</h2>", first);
  assert.equal(second.index, "<p>more</p>".length);
});

test("open containers carry across chunks", () => {
  const first = findVideoSplit("<h2>One</h2><div class=\"wrap\">", fresh());
  assert.deepEqual(first.stack, ["div"]);
  const second = findVideoSplit("<h2>Inside</h2></div><h2>Two</h2>", first);
  assert.equal(second.index, "<h2>Inside</h2></div>".length);
});

test("an h2 inside any open container is skipped and not counted", () => {
  for (const tag of ["div", "section", "details", "blockquote", "figure", "table", "ul", "li", "aside", "center", "dl", "dd"]) {
    const html = `<h2>One</h2><${tag} class="x"><h2>Boxed</h2></${tag}><h2>Two</h2>`;
    assert.equal(html.slice(findVideoSplit(html, fresh()).index!), "<h2>Two</h2>", tag);
  }
  const boxedFirst = "<div class=\"takeaways\"><h2>Key takeaways</h2></div><h2>One</h2><h2>Two</h2>";
  assert.equal(boxedFirst.slice(findVideoSplit(boxedFirst, fresh()).index!), "<h2>Two</h2>");
});

test("tags inside comments are ignored", () => {
  const html = "<!-- <div class=\"old\"> --><h2>One</h2><h2>Two</h2>";
  assert.equal(html.slice(findVideoSplit(html, fresh()).index!), "<h2>Two</h2>");
  const commentedH2 = "<h2>One</h2><!-- <h2>Hidden</h2> --><h2>Two</h2>";
  assert.equal(commentedH2.slice(findVideoSplit(commentedH2, fresh()).index!), "<h2>Two</h2>");
});

test("a self-closing container stays open, as in the HTML parser", () => {
  assert.equal(findVideoSplit("<h2>One</h2><div/><p>x</p><h2>Two</h2>", fresh()).index, null);
});

test("omitted li, dd and dt end tags close like the HTML parser closes them", () => {
  for (const list of ["<ul><li>a<li>b</ul>", "<ol><li>a<li>b<li>c</ol>", "<dl><dt>t<dd>a<dt>u<dd>b</dl>"]) {
    const html = `<h2>One</h2>${list}<h2>Two</h2>`;
    assert.equal(html.slice(findVideoSplit(html, fresh()).index!), "<h2>Two</h2>", list);
  }
});

test("container tags inside scripts and styles don't change depth", () => {
  const html = "<script>document.write('<div>')</script><style>.x{}</style><h2>One</h2><h2>Two</h2>";
  assert.equal(html.slice(findVideoSplit(html, fresh()).index!), "<h2>Two</h2>");
});

test("an h2 inside a pending promo or gated anchor match is passed over", () => {
  const html = "<h2>One</h2><table><tr><td>Anchor phrase</td></tr></table><h2>Two</h2><p>a</p><h2>Three</h2>";
  const anchor = /(Anchor phrase[\s\S]*?<\/(?:p|li|div|h[1-6])>)/i;
  assert.equal(html.slice(findVideoSplit(html, fresh(), [anchor]).index!), "<h2>Three</h2>");
  const elsewhere = /(Not in this post[\s\S]*?<\/p>)/i;
  assert.equal(html.slice(findVideoSplit(html, fresh(), [elsewhere]).index!), "<h2>Two</h2><p>a</p><h2>Three</h2>");
});

test("an afterHeading anchor doesn't push the video past earlier headings", () => {
  const html = "<h2>One</h2><p>a</p><h2>Two</h2><p>b</p><h2>Gated heading</h2><p>c</p>";
  const afterHeading = /<h[1-6][^>]*>[\s\S]*?Gated heading[\s\S]*?<\/h[1-6]>/i;
  assert.equal(html.slice(findVideoSplit(html, fresh(), [afterHeading]).index!), "<h2>Two</h2><p>b</p><h2>Gated heading</h2><p>c</p>");
});

test("no split with fewer than two h2s, and look-alike tags are ignored", () => {
  assert.equal(findVideoSplit("<p>a</p><h2>Only</h2><h2x>no</h2x>", fresh()).index, null);
  const html = "<link rel=\"x\"><h2>One</h2><divider></divider><h2>Two</h2>";
  assert.equal(html.slice(findVideoSplit(html, fresh()).index!), "<h2>Two</h2>");
});

test("VideoObject carries Google's required fields and no contentUrl", () => {
  const schema = getVideoObjectSchema(video(), URL_);
  assert.equal(schema["@type"], "VideoObject");
  assert.equal(schema["@id"], `${URL_}#video`);
  assert.equal(schema.name, "API Testing with Keploy");
  assert.equal(schema.thumbnailUrl, "https://i.ytimg.com/vi/W6kh-TCUQH0/hqdefault.jpg");
  assert.equal(schema.uploadDate, "2026-11-28T10:00:00+05:30");
  assert.equal(schema.duration, "PT45S");
  assert.equal(schema.embedUrl, "https://www.youtube.com/embed/W6kh-TCUQH0");
  assert.ok(!("contentUrl" in schema));
  assert.ok(!("transcript" in schema));
  assert.equal(getVideoObjectSchema(video({ transcript: "Hello" }), URL_).transcript, "Hello");
});

test("article links to the video by @id only when the post has one", () => {
  const base = { title: "T", url: URL_, datePublished: "2026-01-01T00:00:00Z" };
  assert.deepEqual(getBlogPostingSchema({ ...base, hasVideo: true }).video, { "@id": `${URL_}#video` });
  assert.ok(!("video" in getBlogPostingSchema(base)));
});

test("article + VideoObject lint clean together", () => {
  const blocks = [
    getBlogPostingSchema({ title: "T", url: URL_, datePublished: "2026-01-01T00:00:00Z", hasVideo: true }),
    getVideoObjectSchema(video(), URL_),
  ].map((s) => JSON.stringify(s));
  assert.deepEqual(lintBlocks(blocks), []);
});

test("server HTML has a poster and a link, and nothing from the YouTube player", async () => {
  const html = await renderPlayer(video());
  assert.ok(!/<iframe/i.test(html));
  assert.ok(!html.includes("youtube-nocookie.com"));
  assert.ok(!html.includes("youtube.com/embed"));
  assert.ok(!html.includes("<script"));
  assert.match(html, /<a [^>]*href="https:\/\/www\.youtube\.com\/watch\?v=W6kh-TCUQH0"/);
  assert.match(html, /<img [^>]*src="https:\/\/i\.ytimg\.com\/vi\/W6kh-TCUQH0\/hqdefault\.jpg"[^>]*loading="lazy"/);
  assert.match(html, /aspect-video/);
  assert.ok(!html.includes("<details"));
});

test("portrait videos get a 9:16 box capped at 360px, and the transcript renders", async () => {
  const html = await renderPlayer(video({ orientation: "portrait", transcript: "Line one" }));
  assert.match(html, /aspect-\[9\/16\]/);
  assert.match(html, /max-w-\[360px\]/);
  assert.match(html, /<details[^>]*><summary[^>]*>Video transcript<\/summary><p[^>]*>Line one<\/p><\/details>/);
});
