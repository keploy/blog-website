/**
 * Unit tests for the journey cookie reader (lib/journey-attribution.ts) and the
 * visitorId / attribution fields it adds to blog leads (lib/blog-mql.ts).
 *
 * Run via: `npm run test:unit`
 */

import { test, afterEach } from "node:test";
import assert from "node:assert/strict";

import { readJourneyContext } from "../../lib/journey-attribution";
import { sendBlogLead } from "../../lib/blog-mql";

const first = { utm_source: "facebook", utm_campaign: "123", ts: 1 };
const last = { utm_source: "facebook", utm_campaign: "456", fbclid: "abc", ts: 2 };
const attrCookie = `kp_attr=${encodeURIComponent(JSON.stringify({ first, last }))}`;

const g = globalThis as Record<string, unknown>;
const originalFetch = g.fetch;
const originalUrl = process.env.NEXT_PUBLIC_TELEMETRY_URL;

afterEach(() => {
  g.fetch = originalFetch;
  delete g.document;
  if (originalUrl === undefined) delete process.env.NEXT_PUBLIC_TELEMETRY_URL;
  else process.env.NEXT_PUBLIC_TELEMETRY_URL = originalUrl;
});

test("reads visitor id, first/last touch and fbp", () => {
  const ctx = readJourneyContext(`kp_vid=vid-1; ${attrCookie}; _fbp=fb.1.123.456`);
  assert.deepEqual(ctx, {
    visitorId: "vid-1",
    attribution: { first, last, fbp: "fb.1.123.456" },
  });
});

test("omits everything when no journey cookies are set", () => {
  assert.deepEqual(readJourneyContext("other=1"), {});
  assert.deepEqual(readJourneyContext(""), {});
});

test("treats a malformed kp_attr as absent", () => {
  assert.deepEqual(readJourneyContext("kp_vid=vid-1; kp_attr=%7Bnot-json"), { visitorId: "vid-1" });
  assert.deepEqual(readJourneyContext(`kp_attr=${encodeURIComponent('"str"')}`), {});
});

test("keeps fbp without kp_attr and only the touches present", () => {
  const onlyLast = `kp_attr=${encodeURIComponent(JSON.stringify({ last }))}`;
  assert.deepEqual(readJourneyContext("_fbp=fb.1.1.2"), { attribution: { fbp: "fb.1.1.2" } });
  assert.deepEqual(readJourneyContext(onlyLast), { attribution: { last } });
});

function captureLead(cookie?: string): Record<string, unknown> {
  process.env.NEXT_PUBLIC_TELEMETRY_URL = "https://telemetry.test";
  if (cookie !== undefined) g.document = { cookie };
  let body: string | undefined;
  g.fetch = (_url: string, init: { body: string }) => {
    body = init.body;
    return Promise.resolve({ ok: true });
  };
  sendBlogLead({ email: "a@b.co", source: "newsletter", page: "/blog", recaptchaToken: "t" });
  return JSON.parse(body as string);
}

test("sendBlogLead adds visitorId and attribution from cookies", () => {
  const payload = captureLead(`kp_vid=vid-1; ${attrCookie}; _fbp=fb.1.1.2`);
  assert.equal(payload.visitorId, "vid-1");
  assert.deepEqual(payload.attribution, { first, last, fbp: "fb.1.1.2" });
  assert.equal(payload.email, "a@b.co");
});

test("sendBlogLead omits journey fields when cookies are absent", () => {
  const payload = captureLead();
  assert.equal("visitorId" in payload, false);
  assert.equal("attribution" in payload, false);
});
