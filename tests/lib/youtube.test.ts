/**
 * Unit tests for YouTube embeds in WordPress posts (lib/youtube.ts) and their
 * VideoObject schema.
 *
 * Run via: `npm run test:unit`
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { getPostVideos } from "../../lib/youtube-server";
import {
  findYouTubeEmbeds,
  hasVideoSchemaFields,
  renderVideoFacade,
  replaceYouTubeEmbeds,
  type PostVideo,
} from "../../lib/youtube";
import { getBlogPostingSchema, getVideoObjectSchema } from "../../lib/structured-data";
import { lintBlocks } from "../../scripts/validate-schema";

const URL_ = "https://keploy.io/blog/community/x";

const block = (id: string, aspect = "16-9", caption = "") =>
  `<figure class="wp-block-embed is-type-video is-provider-youtube wp-block-embed-youtube wp-embed-aspect-${aspect} wp-has-aspect-ratio">` +
  `<div class="wp-block-embed__wrapper"><iframe loading="lazy" title="Video &amp; title" width="500" height="281" ` +
  `src="https://www.youtube.com/embed/${id}?feature=oembed" frameborder="0" allowfullscreen></iframe></div>` +
  (caption ? `<figcaption class="wp-element-caption">${caption}</figcaption>` : "") +
  `</figure>`;

const apiVideo = (overrides: Partial<PostVideo> = {}): PostVideo => ({
  youtubeId: "nUbQKVZ8Cuc",
  title: "Integration Testing Tools 2026",
  description: "Which tools make you write tests.",
  uploadDate: "2026-11-28T10:00:00Z",
  duration: "PT58S",
  thumbnailUrl: "https://i.ytimg.com/vi/nUbQKVZ8Cuc/maxresdefault.jpg",
  orientation: "portrait",
  ...overrides,
});

test("finds WordPress embed blocks, unresolved embed URLs and raw iframes, in order", () => {
  const html =
    "<p>intro</p>" +
    block("nUbQKVZ8Cuc", "9-16") +
    `<figure class="wp-block-embed is-type-video is-provider-youtube wp-block-embed-youtube"><div class="wp-block-embed__wrapper">\nhttps://www.youtube.com/watch?v=W6kh-TCUQH0&amp;t=10\n</div></figure>` +
    `<iframe width="640" height="360" src="https://www.youtube-nocookie.com/embed/abcDEF12345" title="Raw"></iframe>` +
    block("nUbQKVZ8Cuc");
  const embeds = findYouTubeEmbeds(html);
  assert.deepEqual(embeds.map((e) => e.youtubeId), ["nUbQKVZ8Cuc", "W6kh-TCUQH0", "abcDEF12345"]);
  assert.equal(embeds[0].orientation, "portrait");
  assert.equal(embeds[0].title, "Video &amp; title");
  assert.equal(embeds[2].orientation, "landscape");
});

test("ignores plain YouTube links, other providers, playlists and non-YouTube iframes", () => {
  const html =
    `<p>See <a href="https://www.youtube.com/watch?v=W6kh-TCUQH0">this video</a>.</p>` +
    `<figure class="wp-block-embed is-provider-twitter"><div class="wp-block-embed__wrapper">https://x.com/a/status/1</div></figure>` +
    `<iframe src="https://www.youtube.com/embed/videoseries?list=PL123"></iframe>` +
    `<iframe src="https://player.vimeo.com/video/123"></iframe>` +
    `<figure class="wp-block-image"><img src="/a.png" alt=""></figure>`;
  assert.deepEqual(findYouTubeEmbeds(html), []);
  assert.equal(replaceYouTubeEmbeds(html, []), html);
});

test("replaces each embed with a poster and watch link, no iframe, keeping the writer's caption", () => {
  const html = `<p>a</p>${block("nUbQKVZ8Cuc", "9-16", "Watch <em>this</em>")}<p>b</p>`;
  const out = replaceYouTubeEmbeds(html, [apiVideo()]);
  assert.ok(!/<iframe/i.test(out));
  assert.ok(!out.includes("youtube.com/embed"));
  assert.match(out, /^<p>a<\/p><figure class="blog-video blog-video--pillarbox" data-testid="blog-video">/);
  assert.match(out, /<a class="blog-video__play" href="https:\/\/www\.youtube\.com\/watch\?v=nUbQKVZ8Cuc" data-video-id="nUbQKVZ8Cuc"/);
  assert.match(out, /<img src="https:\/\/i\.ytimg\.com\/vi\/nUbQKVZ8Cuc\/maxresdefault\.jpg"[^>]*loading="lazy"/);
  assert.match(out, /<figcaption>Watch <em>this<\/em><\/figcaption><\/figure><p>b<\/p>$/);
});

test("without API data the player still renders from the embed markup", () => {
  const out = replaceYouTubeEmbeds(block("W6kh-TCUQH0"), []);
  assert.match(out, /hqdefault\.jpg/);
  assert.match(out, /aria-label="Play video: Video &amp; title"/);
  assert.ok(!out.includes("<figcaption"), "no caption unless the writer wrote one");
});

test("start times on the embed or pasted URL carry into the watch link and the player", () => {
  const raw = `<iframe width="640" height="360" src="https://www.youtube.com/embed/W6kh-TCUQH0?start=90"></iframe>`;
  assert.match(replaceYouTubeEmbeds(raw, []), /href="https:\/\/www\.youtube\.com\/watch\?v=W6kh-TCUQH0&amp;t=90s" data-video-id="W6kh-TCUQH0" data-video-params="start=90"/);
  const unresolved = `<figure class="wp-block-embed is-provider-youtube"><div class="wp-block-embed__wrapper">https://youtu.be/W6kh-TCUQH0?t=1m5s</div></figure>`;
  assert.match(replaceYouTubeEmbeds(unresolved, []), /data-video-params="start=65"/);
  const fragment = `<figure class="wp-block-embed is-provider-youtube"><div class="wp-block-embed__wrapper">https://youtu.be/W6kh-TCUQH0#t=30</div></figure>`;
  assert.match(replaceYouTubeEmbeds(fragment, []), /data-video-params="start=30"/);
  assert.ok(!replaceYouTubeEmbeds(block("W6kh-TCUQH0"), []).includes("data-video-params"));
});

test("the embed's own player options carry over, minus autoplay and tracking", () => {
  const raw = `<iframe src="https://www.youtube.com/embed/W6kh-TCUQH0?list=PLabc&amp;end=60&amp;loop=1&amp;autoplay=0&amp;feature=oembed&amp;si=xyz"></iframe>`;
  const out = replaceYouTubeEmbeds(raw, []);
  assert.match(out, /data-video-params="list=PLabc&amp;end=60&amp;loop=1"/);
  assert.match(out, /href="https:\/\/www\.youtube\.com\/watch\?v=W6kh-TCUQH0&amp;list=PLabc"/);
  const watchUrl = `<figure class="wp-block-embed is-provider-youtube"><div class="wp-block-embed__wrapper">https://www.youtube.com/watch?v=W6kh-TCUQH0&amp;list=PLabc&amp;pp=ygU&amp;t=10</div></figure>`;
  assert.match(replaceYouTubeEmbeds(watchUrl, []), /data-video-params="list=PLabc&amp;start=10"/);
});

test("a div or p holding only the iframe is replaced whole", () => {
  const wrapped = `<p>a</p><div style="position:relative;padding-bottom:56.25%;height:0"><iframe style="position:absolute" src="https://www.youtube.com/embed/W6kh-TCUQH0"></iframe></div><p>b</p>`;
  assert.match(replaceYouTubeEmbeds(wrapped, []), /^<p>a<\/p><figure class="blog-video"[\s\S]*<\/figure><p>b<\/p>$/);
  const para = `<p><iframe width="560" height="315" src="https://www.youtube.com/embed/W6kh-TCUQH0"></iframe></p>`;
  assert.match(replaceYouTubeEmbeds(para, []), /^<figure class="blog-video"[\s\S]*<\/figure>$/);
  const vimeo = `<div class="v"><iframe src="https://player.vimeo.com/video/1"></iframe></div>`;
  assert.equal(replaceYouTubeEmbeds(vimeo, []), vimeo);
});

test("every player is 16:9; vertical sources get a pillarboxed poster, WordPress aspect first", () => {
  const out = replaceYouTubeEmbeds(block("nUbQKVZ8Cuc", "9-16"), [apiVideo({ orientation: "landscape" })]);
  assert.match(out, /class="blog-video blog-video--pillarbox"/);
  assert.match(out, /width="1280" height="720"/);
  const raw = `<iframe src="https://www.youtube.com/embed/nUbQKVZ8Cuc"></iframe>`;
  assert.match(replaceYouTubeEmbeds(raw, [apiVideo({ orientation: "portrait" })]), /blog-video--pillarbox/);
  assert.match(replaceYouTubeEmbeds(block("W6kh-TCUQH0"), []), /class="blog-video" data-testid/);
});

test("a vertical video logs one build warning", async () => {
  const saved = { key: process.env.YOUTUBE_API_KEY, warn: console.warn };
  delete process.env.YOUTUBE_API_KEY;
  const warnings: string[] = [];
  console.warn = (msg: string) => warnings.push(msg);
  try {
    await getPostVideos(block("Vert-ical01", "9-16") + block("Wide-video1"));
    await getPostVideos(block("Vert-ical01", "9-16"));
    const vertical = warnings.filter((w) => w.includes("Vert-ical01"));
    assert.equal(vertical.length, 1);
    assert.match(vertical[0], /vertical \(9:16\).*16:9/);
    assert.ok(!warnings.some((w) => w.includes("Wide-video1")));
  } finally {
    console.warn = saved.warn;
    if (saved.key !== undefined) process.env.YOUTUBE_API_KEY = saved.key;
  }
});

test("a YouTube iframe inside a non-embed figure is converted too", () => {
  const html = `<figure class="video"><iframe width="640" height="360" src="https://www.youtube.com/embed/W6kh-TCUQH0"></iframe><figcaption>c</figcaption></figure>`;
  assert.deepEqual(findYouTubeEmbeds(html).map((e) => e.youtubeId), ["W6kh-TCUQH0"]);
  const out = replaceYouTubeEmbeds(html, []);
  assert.ok(!/<iframe/.test(out));
  assert.match(out, /^<figure class="video"><figure class="blog-video"/);
});

test("titles are HTML-escaped in the player markup", () => {
  const out = renderVideoFacade(apiVideo({ title: `"><script>alert(1)</script>` }));
  assert.ok(!out.includes("<script>"));
  assert.match(out, /data-video-title="&quot;&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt;"/);
});

test("getPostVideos returns fallbacks without an API key and no schema-ready videos", async () => {
  const saved = process.env.YOUTUBE_API_KEY;
  delete process.env.YOUTUBE_API_KEY;
  const warn = console.warn;
  console.warn = () => {};
  try {
    const { videos } = await getPostVideos(block("Zz9-_abcdeF", "9-16"));
    assert.equal(videos.length, 1);
    assert.equal(videos[0].orientation, "portrait");
    assert.equal(videos[0].uploadDate, undefined);
    assert.ok(!hasVideoSchemaFields(videos[0]));
    assert.deepEqual(await getPostVideos(null), { videos: [], retrySoon: false });
  } finally {
    console.warn = warn;
    if (saved !== undefined) process.env.YOUTUBE_API_KEY = saved;
  }
});

test("getPostVideos maps a YouTube Data API response", async () => {
  const saved = { key: process.env.YOUTUBE_API_KEY, fetch: globalThis.fetch };
  process.env.YOUTUBE_API_KEY = "test-key";
  let requested = "";
  globalThis.fetch = (async (url: string) => {
    requested = url;
    return new Response(
      JSON.stringify({
        items: [
          {
            id: "Ab3-_xyzQ12",
            snippet: {
              title: "Short title",
              description: "First paragraph.\n\nSecond paragraph with links.",
              publishedAt: "2026-11-28T10:00:00Z",
              thumbnails: { high: { url: "https://i.ytimg.com/vi/Ab3-_xyzQ12/hqdefault.jpg" }, maxres: { url: "https://i.ytimg.com/vi/Ab3-_xyzQ12/maxresdefault.jpg" } },
            },
            contentDetails: { duration: "PT58S" },
            player: { embedWidth: 405, embedHeight: 720 },
          },
        ],
      }),
      { status: 200 },
    );
  }) as typeof fetch;
  try {
    const { videos: [v] } = await getPostVideos(block("Ab3-_xyzQ12"));
    assert.match(requested, /part=snippet,contentDetails,player&maxWidth=1280&id=Ab3-_xyzQ12&key=test-key/);
    assert.deepEqual(v, {
      youtubeId: "Ab3-_xyzQ12",
      title: "Short title",
      description: "First paragraph.",
      uploadDate: "2026-11-28T10:00:00Z",
      duration: "PT58S",
      thumbnailUrl: "https://i.ytimg.com/vi/Ab3-_xyzQ12/maxresdefault.jpg",
      orientation: "portrait",
    });
    assert.ok(hasVideoSchemaFields(v));
  } finally {
    globalThis.fetch = saved.fetch;
    if (saved.key === undefined) delete process.env.YOUTUBE_API_KEY;
    else process.env.YOUTUBE_API_KEY = saved.key;
  }
});

test("API lookups are batched 50 ids at a time, skip zero durations and trim long descriptions", async () => {
  const saved = { key: process.env.YOUTUBE_API_KEY, fetch: globalThis.fetch };
  process.env.YOUTUBE_API_KEY = "test-key";
  const ids = Array.from({ length: 51 }, (_, i) => `b${String(i).padStart(2, "0")}_batch00`.slice(0, 11));
  const calls: string[][] = [];
  globalThis.fetch = (async (url: string) => {
    const requested = new URL(url).searchParams.get("id")!.split(",");
    calls.push(requested);
    return new Response(JSON.stringify({ items: requested.map((id) => ({
      id,
      snippet: { title: id, description: "x".repeat(600), publishedAt: "2026-01-01T00:00:00Z", thumbnails: {} },
      contentDetails: { duration: "P0D" },
    })) }), { status: 200 });
  }) as typeof fetch;
  try {
    const { videos } = await getPostVideos(ids.map((id) => block(id)).join(""));
    assert.deepEqual(calls.map((c) => c.length), [50, 1]);
    assert.equal(videos.length, 51);
    assert.equal(videos[0].duration, undefined);
    assert.equal(videos[0].description!.length, 498);
    assert.ok(videos[0].description!.endsWith("…"));
  } finally {
    globalThis.fetch = saved.fetch;
    if (saved.key === undefined) delete process.env.YOUTUBE_API_KEY;
    else process.env.YOUTUBE_API_KEY = saved.key;
  }
});

test("only Keploy's own channel is credited as creator", () => {
  assert.equal((getVideoObjectSchema(apiVideo({ channelId: "UC6OTg7F4o0WkmNtSoob34lg" }), URL_).creator as any)["@id"], "https://keploy.io/#organization");
  assert.ok(!("creator" in getVideoObjectSchema(apiVideo({ channelId: "UCsomeoneElse000000000a" }), URL_)));
  assert.ok(!("creator" in getVideoObjectSchema(apiVideo(), URL_)));
});

test("a failed refresh keeps the last good metadata and pauses further lookups", async () => {
  const saved = { key: process.env.YOUTUBE_API_KEY, fetch: globalThis.fetch, now: Date.now, warn: console.warn };
  process.env.YOUTUBE_API_KEY = "test-key";
  console.warn = () => {};
  let calls = 0;
  let fail = false;
  globalThis.fetch = (async () => {
    calls++;
    if (fail) throw new Error("timeout");
    return new Response(JSON.stringify({ items: [{ id: "Stale-ok123", snippet: { title: "T", publishedAt: "2026-01-01T00:00:00Z", thumbnails: {} } }] }), { status: 200 });
  }) as typeof fetch;
  try {
    const html = block("Stale-ok123");
    assert.ok(hasVideoSchemaFields((await getPostVideos(html)).videos[0]));
    const later = Date.now() + 2 * 86400 * 1000;
    Date.now = () => later;
    fail = true;
    const { videos: [stale], retrySoon } = await getPostVideos(html);
    assert.equal(stale.uploadDate, "2026-01-01T00:00:00Z", "stale entry used after a failed refresh");
    assert.equal(retrySoon, false, "no retry needed when the stale entry still has schema fields");
    const before = calls;
    const paused = await getPostVideos(block("Paused-0001"));
    assert.equal(calls, before, "no request while lookups are paused");
    assert.equal(paused.retrySoon, true, "a page with no usable metadata asks for an early revalidate");
  } finally {
    globalThis.fetch = saved.fetch;
    Date.now = saved.now;
    console.warn = saved.warn;
    if (saved.key === undefined) delete process.env.YOUTUBE_API_KEY;
    else process.env.YOUTUBE_API_KEY = saved.key;
  }
});

test("a paragraph with text around the iframe is split around the player", () => {
  const html = `<p class="x">Watch: <iframe src="https://www.youtube.com/embed/W6kh-TCUQH0"></iframe> then read on.</p>`;
  const out = replaceYouTubeEmbeds(html, []);
  assert.match(out, /^<p class="x">Watch: <\/p><figure class="blog-video"[\s\S]*<\/figure><p class="x"> then read on\.<\/p>$/);
  assert.ok(!/<p[^>]*>[^<]*<figure/.test(out.replace(/^<p class="x">Watch: <\/p>/, "")));
  const two = `<p>A <iframe src="https://www.youtube.com/embed/W6kh-TCUQH0"></iframe> B <iframe src="https://www.youtube.com/embed/nUbQKVZ8Cuc"></iframe> C</p>`;
  const outTwo = replaceYouTubeEmbeds(two, []);
  assert.equal((outTwo.match(/data-testid="blog-video"/g) || []).length, 2);
  assert.ok(!/<iframe/.test(outTwo));
});

test("emoji entities in iframe titles decode to the right character", () => {
  const out = replaceYouTubeEmbeds(`<iframe title="Fun &#128512; &#x1F680; video" src="https://www.youtube.com/embed/W6kh-TCUQH0"></iframe>`, []);
  assert.match(out, /aria-label="Play video: Fun 😀 🚀 video"/);
});

test("the watch link keeps the playlist position", () => {
  const out = replaceYouTubeEmbeds(`<iframe src="https://www.youtube.com/embed/W6kh-TCUQH0?list=PLabc&amp;index=3"></iframe>`, []);
  assert.match(out, /href="https:\/\/www\.youtube\.com\/watch\?v=W6kh-TCUQH0&amp;list=PLabc&amp;index=3"/);
});

test("a deleted video loses its metadata and a malformed item doesn't pause lookups", async () => {
  const saved = { key: process.env.YOUTUBE_API_KEY, fetch: globalThis.fetch, now: Date.now };
  process.env.YOUTUBE_API_KEY = "test-key";
  let gone = false;
  let calls = 0;
  globalThis.fetch = (async (url: string) => {
    calls++;
    const ids = new URL(url).searchParams.get("id")!.split(",");
    const items = ids.flatMap((id): unknown[] => {
      if (id === "Gone-vid001" && gone) return [];
      if (id === "Broken-item") return [{ id, snippet: { title: "x", description: 123, publishedAt: "2026-01-01T00:00:00Z" } }];
      return [{ id, snippet: { title: id, publishedAt: "2026-01-01T00:00:00Z", thumbnails: {} } }];
    });
    return new Response(JSON.stringify({ items }), { status: 200 });
  }) as typeof fetch;
  // Run past the lookup pause the stale-cache test leaves behind (module state).
  const base = saved.now() + 5 * 86400 * 1000;
  Date.now = () => base;
  try {
    assert.ok(hasVideoSchemaFields((await getPostVideos(block("Gone-vid001"))).videos[0]));
    const later = base + 2 * 86400 * 1000;
    Date.now = () => later;
    gone = true;
    const { videos: [deleted], retrySoon } = await getPostVideos(block("Gone-vid001"), { modified: new Date(later - 3600 * 1000).toISOString() });
    assert.equal(deleted.uploadDate, undefined, "a video the API no longer returns gets no VideoObject");
    assert.equal(retrySoon, true, "a post changed in the last 48h may be waiting on a scheduled video: revalidate early");
    const old = await getPostVideos(block("Gone-vid001"), { modified: new Date(later - 30 * 86400 * 1000).toISOString() });
    assert.equal(old.retrySoon, false, "a long-dead embed on an old post doesn't keep revalidating hourly");
    const { videos, retrySoon: retryMalformed } = await getPostVideos(block("Broken-item") + block("Fine-vid001"));
    assert.equal(videos[0].uploadDate, undefined);
    assert.equal(retryMalformed, true, "an unreadable item counts as a failed lookup");
    assert.ok(hasVideoSchemaFields(videos[1]), "the good item in the same batch still resolves");
    const before = calls;
    await getPostVideos(block("Next-vid001"));
    assert.equal(calls, before + 1, "lookups are not paused by a malformed item");
  } finally {
    globalThis.fetch = saved.fetch;
    Date.now = saved.now;
    if (saved.key === undefined) delete process.env.YOUTUBE_API_KEY;
    else process.env.YOUTUBE_API_KEY = saved.key;
  }
});

test("a YouTube iframe after a non-YouTube one in the same paragraph is still converted", () => {
  const html = `<p>Demo <iframe src="https://player.vimeo.com/video/1"></iframe> and <iframe src="https://www.youtube.com/embed/W6kh-TCUQH0"></iframe></p>`;
  assert.deepEqual(findYouTubeEmbeds(html).map((e) => e.youtubeId), ["W6kh-TCUQH0"]);
  const out = replaceYouTubeEmbeds(html, []);
  assert.match(out, /^<p>Demo <iframe src="https:\/\/player\.vimeo\.com\/video\/1"><\/iframe><\/p><p> and <\/p><figure class="blog-video"/);
  const vimeoOnly = `<p>Demo <iframe src="https://player.vimeo.com/video/1"></iframe> end</p>`;
  assert.equal(replaceYouTubeEmbeds(vimeoOnly, []), vimeoOnly);
});

test("an iframe with fallback content is matched", () => {
  const html = `<iframe src="https://www.youtube.com/embed/W6kh-TCUQH0">Your browser does not support iframes.</iframe><p>after</p>`;
  const out = replaceYouTubeEmbeds(html, []);
  assert.match(out, /^<figure class="blog-video"[\s\S]*<\/figure><p>after<\/p>$/);
});

test("a deleted video is not requested again until its entry expires", async () => {
  const saved = { key: process.env.YOUTUBE_API_KEY, fetch: globalThis.fetch, now: Date.now };
  process.env.YOUTUBE_API_KEY = "test-key";
  const base = saved.now() + 9 * 86400 * 1000;
  Date.now = () => base;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    return new Response(JSON.stringify({ items: [] }), { status: 200 });
  }) as typeof fetch;
  try {
    await getPostVideos(block("Dead-video1"));
    await getPostVideos(block("Dead-video1"));
    assert.equal(calls, 1, "second render uses the cached 'not found'");
    Date.now = () => base + 2 * 86400 * 1000;
    await getPostVideos(block("Dead-video1"));
    assert.equal(calls, 2, "asked again once the entry expired");
  } finally {
    globalThis.fetch = saved.fetch;
    Date.now = saved.now;
    if (saved.key === undefined) delete process.env.YOUTUBE_API_KEY;
    else process.env.YOUTUBE_API_KEY = saved.key;
  }
});

test("a wrapper div with more than the iframe never swallows later content", () => {
  const html =
    `<div class="video-container"><iframe src="https://www.youtube.com/embed/AAAAAAAAAAA"></iframe><br>Watch above</div>` +
    `<h2>Section</h2><p>Lots of text</p>` +
    `<figure class="wp-block-embed is-provider-youtube"><div class="wp-block-embed__wrapper"><iframe src="https://www.youtube.com/embed/BBBBBBBBBBB"></iframe></div></figure>`;
  const out = replaceYouTubeEmbeds(html, []);
  assert.ok(out.includes("<h2>Section</h2><p>Lots of text</p>"), "content between embeds is kept");
  assert.ok(out.includes("<br>Watch above</div>"));
  assert.equal((out.match(/data-testid="blog-video"/g) || []).length, 2);
  assert.equal((out.match(/<figure\b/g) || []).length, (out.match(/<\/figure>/g) || []).length, "no stray </figure>");
  assert.deepEqual(findYouTubeEmbeds(html).map((e) => e.youtubeId), ["AAAAAAAAAAA", "BBBBBBBBBBB"]);
  const vimeoFirst = html.replace("https://www.youtube.com/embed/AAAAAAAAAAA", "https://player.vimeo.com/video/1");
  assert.deepEqual(findYouTubeEmbeds(vimeoFirst).map((e) => e.youtubeId), ["BBBBBBBBBBB"]);
  assert.ok(replaceYouTubeEmbeds(vimeoFirst, []).includes("<h2>Section</h2><p>Lots of text</p>"));
});

test("a split paragraph keeps its id on the first half only, and inline wrappers are never cut", () => {
  const html = `<p id="intro" class="x">Hi <iframe src="https://www.youtube.com/embed/W6kh-TCUQH0"></iframe> there</p>`;
  const out = replaceYouTubeEmbeds(html, []);
  assert.equal((out.match(/id="intro"/g) || []).length, 1);
  assert.match(out, /<p class="x"> there<\/p>$/);
  const wrapped = `<p id="intro">Hi <span><iframe src="https://www.youtube.com/embed/W6kh-TCUQH0"></iframe></span> there</p>`;
  assert.equal(replaceYouTubeEmbeds(wrapped, []), wrapped);
});

test("a video the API doesn't return is rechecked after an hour, not a day", async () => {
  const saved = { key: process.env.YOUTUBE_API_KEY, fetch: globalThis.fetch, now: Date.now, warn: console.warn };
  process.env.YOUTUBE_API_KEY = "test-key";
  console.warn = () => {};
  const base = saved.now() + 20 * 86400 * 1000;
  Date.now = () => base;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    return new Response(JSON.stringify({ items: [] }), { status: 200 });
  }) as typeof fetch;
  try {
    await getPostVideos(block("Sched-uled1"));
    Date.now = () => base + 30 * 60 * 1000;
    await getPostVideos(block("Sched-uled1"));
    assert.equal(calls, 1, "within the hour the miss is cached");
    Date.now = () => base + 61 * 60 * 1000;
    await getPostVideos(block("Sched-uled1"));
    assert.equal(calls, 2, "after an hour it is asked again");
  } finally {
    globalThis.fetch = saved.fetch;
    Date.now = saved.now;
    console.warn = saved.warn;
    if (saved.key === undefined) delete process.env.YOUTUBE_API_KEY;
    else process.env.YOUTUBE_API_KEY = saved.key;
  }
});

test("paragraph and wrapper ids survive the conversion", () => {
  const first = replaceYouTubeEmbeds(`<p id="demo"><iframe src="https://www.youtube.com/embed/W6kh-TCUQH0"></iframe> Some text after</p>`, []);
  assert.match(first, /<\/figure><p id="demo"> Some text after<\/p>$/);
  const only = replaceYouTubeEmbeds(`<p id="solo"><iframe src="https://www.youtube.com/embed/W6kh-TCUQH0"></iframe></p>`, []);
  assert.match(only, /^<figure id="solo" class="blog-video"/);
  const fluid = replaceYouTubeEmbeds(`<div id="vid" class="video-wrap"><iframe src="https://www.youtube.com/embed/W6kh-TCUQH0"></iframe></div>`, []);
  assert.match(fluid, /^<figure id="vid" class="blog-video"/);
});

test("&nbsp; or <br> beside the iframe doesn't leave an empty paragraph", () => {
  for (const html of [
    `<p>&nbsp;<iframe src="https://www.youtube.com/embed/W6kh-TCUQH0"></iframe></p>`,
    `<p><iframe src="https://www.youtube.com/embed/W6kh-TCUQH0"></iframe><br></p>`,
  ]) {
    assert.match(replaceYouTubeEmbeds(html, []), /^<figure class="blog-video"[\s\S]*<\/figure>$/, html);
  }
});

test("noscript fallbacks are left alone and lazy-loaded data-src iframes convert", () => {
  const html =
    `<iframe data-src="https://www.youtube.com/embed/W6kh-TCUQH0" src="about:blank" class="lazyload"></iframe>` +
    `<noscript><iframe src="https://www.youtube.com/embed/W6kh-TCUQH0"></iframe></noscript>`;
  const out = replaceYouTubeEmbeds(html, []);
  assert.match(out, /^<figure class="blog-video"[\s\S]*<\/figure><noscript><iframe src="https:\/\/www\.youtube\.com\/embed\/W6kh-TCUQH0"><\/iframe><\/noscript>$/);
  assert.deepEqual(findYouTubeEmbeds(html).map((e) => e.youtubeId), ["W6kh-TCUQH0"]);
});

test("a structural div keeps its layout; only the iframe inside converts", () => {
  const html = `<div class="wp-block-column" style="flex-basis:66.66%"><iframe src="https://www.youtube.com/embed/W6kh-TCUQH0"></iframe></div>`;
  assert.match(replaceYouTubeEmbeds(html, []), /^<div class="wp-block-column" style="flex-basis:66\.66%"><figure class="blog-video"[\s\S]*<\/figure><\/div>$/);
  const padded = `<div style="position:relative;padding-bottom:56.25%;height:0"><iframe src="https://www.youtube.com/embed/W6kh-TCUQH0"></iframe></div>`;
  assert.match(replaceYouTubeEmbeds(padded, []), /^<figure class="blog-video"[\s\S]*<\/figure>$/);
});

test("embed block alignment carries over to the player", () => {
  const html = block("W6kh-TCUQH0").replace('class="wp-block-embed ', 'class="wp-block-embed alignwide ');
  assert.match(replaceYouTubeEmbeds(html, []), /^<figure class="blog-video alignwide" data-testid="blog-video">/);
});

test("start=0 doesn't hide a t= offset", () => {
  const out = replaceYouTubeEmbeds(`<iframe src="https://www.youtube.com/embed/W6kh-TCUQH0?start=0&amp;t=30"></iframe>`, []);
  assert.match(out, /data-video-params="start=30"/);
});

test("posts rendered in parallel share one lookup per video", async () => {
  const saved = { key: process.env.YOUTUBE_API_KEY, fetch: globalThis.fetch, now: Date.now };
  process.env.YOUTUBE_API_KEY = "test-key";
  const base = saved.now() + 40 * 86400 * 1000;
  Date.now = () => base;
  let calls = 0;
  globalThis.fetch = (async (url: string) => {
    calls++;
    await new Promise((r) => setTimeout(r, 20));
    const ids = new URL(url).searchParams.get("id")!.split(",");
    return new Response(JSON.stringify({ items: ids.map((id) => ({ id, snippet: { title: id, publishedAt: "2026-01-01T00:00:00Z", thumbnails: {} } })) }), { status: 200 });
  }) as typeof fetch;
  try {
    const results = await Promise.all(Array.from({ length: 5 }, () => getPostVideos(block("Shared-vid1"))));
    assert.equal(calls, 1);
    assert.ok(results.every((r) => hasVideoSchemaFields(r.videos[0])));
  } finally {
    globalThis.fetch = saved.fetch;
    Date.now = saved.now;
    if (saved.key === undefined) delete process.env.YOUTUBE_API_KEY;
    else process.env.YOUTUBE_API_KEY = saved.key;
  }
});

test("a noscript copy inside the same paragraph stays untouched and isn't a second player", () => {
  const html =
    `<p><iframe data-src="https://www.youtube.com/embed/W6kh-TCUQH0" src="about:blank"></iframe>` +
    `<noscript><iframe src="https://www.youtube.com/embed/W6kh-TCUQH0"></iframe></noscript></p>`;
  const out = replaceYouTubeEmbeds(html, []);
  assert.equal((out.match(/data-testid="blog-video"/g) || []).length, 1);
  assert.match(out, /<\/figure><p><noscript><iframe src="https:\/\/www\.youtube\.com\/embed\/W6kh-TCUQH0"><\/iframe><\/noscript><\/p>$/);
});

test("iframes inside code samples are left as code and aren't counted as videos", () => {
  const html =
    `<pre><code><iframe src="https://www.youtube.com/embed/W6kh-TCUQH0"></iframe></code></pre>` +
    `<p>Inline: <code><iframe src="https://www.youtube.com/embed/nUbQKVZ8Cuc"></iframe></code></p>`;
  assert.equal(replaceYouTubeEmbeds(html, []), html);
  assert.deepEqual(findYouTubeEmbeds(html), []);
});

test("VideoObject carries Google's required fields, indexed @ids and no contentUrl", () => {
  const first = getVideoObjectSchema(apiVideo(), URL_, 0);
  assert.equal(first["@id"], `${URL_}#video`);
  assert.equal(first.uploadDate, "2026-11-28T10:00:00Z");
  assert.equal(first.duration, "PT58S");
  assert.equal(first.embedUrl, "https://www.youtube.com/embed/nUbQKVZ8Cuc");
  assert.ok(!("contentUrl" in first));
  assert.equal(getVideoObjectSchema(apiVideo(), URL_, 1)["@id"], `${URL_}#video-2`);
  assert.ok(!("description" in getVideoObjectSchema(apiVideo({ description: undefined }), URL_)));
});

test("article references one video by @id, or several as an array", () => {
  const base = { title: "T", url: URL_, datePublished: "2026-01-01T00:00:00Z" };
  assert.deepEqual(getBlogPostingSchema({ ...base, videoCount: 1 }).video, { "@id": `${URL_}#video` });
  assert.deepEqual(getBlogPostingSchema({ ...base, videoCount: 2 }).video, [{ "@id": `${URL_}#video` }, { "@id": `${URL_}#video-2` }]);
  assert.ok(!("video" in getBlogPostingSchema(base)));
});

test("article + VideoObjects lint clean together", () => {
  const blocks = [
    getBlogPostingSchema({ title: "T", url: URL_, datePublished: "2026-01-01T00:00:00Z", videoCount: 2 }),
    getVideoObjectSchema(apiVideo(), URL_, 0),
    getVideoObjectSchema(apiVideo({ youtubeId: "W6kh-TCUQH0", orientation: "landscape" }), URL_, 1),
  ].map((s) => JSON.stringify(s));
  assert.deepEqual(lintBlocks(blocks), []);
});
