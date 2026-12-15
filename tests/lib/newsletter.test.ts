import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_NEWSLETTER_ENDPOINT,
  NEWSLETTER_CONSENT_WORDING_BY_VERSION,
  NEWSLETTER_CONSENT_WORDING_VERSION,
  NEWSLETTER_DISCLOSURE_FOOTER_PREFIX,
  NEWSLETTER_DISCLOSURE_FOOTER_STRONG,
  NEWSLETTER_DISCLOSURE_FOOTER_SUFFIX,
  NEWSLETTER_DISCLOSURE_HEADLINE,
  NEWSLETTER_PRIVACY_LINK_TEXT,
  NEWSLETTER_PRIVACY_POLICY_URL,
  NewsletterSubscribeError,
  formatRenderedNewsletterDisclosure,
  mapNewsletterErrorMessage,
  resolveNewsletterEndpoint,
} from "../../lib/newsletter";

describe("resolveNewsletterEndpoint", () => {
  it("defaults to https://api.keploy.io/public/newsletter when unset or blank", () => {
    assert.equal(resolveNewsletterEndpoint(undefined), DEFAULT_NEWSLETTER_ENDPOINT);
    assert.equal(resolveNewsletterEndpoint(""), DEFAULT_NEWSLETTER_ENDPOINT);
    assert.equal(resolveNewsletterEndpoint("   "), DEFAULT_NEWSLETTER_ENDPOINT);
  });

  it("rewrites legacy GraphQL /query URLs to /public/newsletter without requiring a Vercel env change", () => {
    assert.equal(
      resolveNewsletterEndpoint("https://api.keploy.io/query"),
      "https://api.keploy.io/public/newsletter"
    );
    assert.equal(
      resolveNewsletterEndpoint("https://api.keploy.io/query/"),
      "https://api.keploy.io/public/newsletter"
    );
    assert.equal(
      resolveNewsletterEndpoint("https://api.staging.keploy.io/query"),
      "https://api.staging.keploy.io/public/newsletter"
    );
  });

  it("preserves explicit non-/query endpoints (custom staging or local mock)", () => {
    assert.equal(
      resolveNewsletterEndpoint("https://api.staging.keploy.io/public/newsletter"),
      "https://api.staging.keploy.io/public/newsletter"
    );
    assert.equal(
      resolveNewsletterEndpoint("http://127.0.0.1:8081/public/newsletter"),
      "http://127.0.0.1:8081/public/newsletter"
    );
  });

  it("falls back safely on invalid or non-http(s) URLs", () => {
    assert.equal(resolveNewsletterEndpoint("not-a-url"), DEFAULT_NEWSLETTER_ENDPOINT);
    assert.equal(resolveNewsletterEndpoint("javascript:alert(1)"), DEFAULT_NEWSLETTER_ENDPOINT);
  });
});

describe("mapNewsletterErrorMessage", () => {
  it("returns specific actionable messages per HTTP/error code instead of a generic catch-all", () => {
    const rateLimited = mapNewsletterErrorMessage(
      new NewsletterSubscribeError("too many", 429, "rate_limited")
    );
    const tooLarge = mapNewsletterErrorMessage(
      new NewsletterSubscribeError("payload too large", 413, "body_too_large")
    );
    const invalidEmail = mapNewsletterErrorMessage(
      new NewsletterSubscribeError("invalid", 400, "invalid_email")
    );
    const recaptchaMissing = mapNewsletterErrorMessage(
      new NewsletterSubscribeError("missing", 400, "recaptcha_token_missing")
    );
    const recaptchaFail = mapNewsletterErrorMessage(
      new NewsletterSubscribeError("captcha", 400, "recaptcha_verification_failed")
    );
    const notEnabled = mapNewsletterErrorMessage(
      new NewsletterSubscribeError("off", 501, "FEATURE_NOT_ENABLED")
    );
    const unavailable = mapNewsletterErrorMessage(
      new NewsletterSubscribeError("down", 503, "storage_error")
    );
    const serverErr = mapNewsletterErrorMessage(
      new NewsletterSubscribeError("err", 500, "verification_error")
    );
    const networkErr = mapNewsletterErrorMessage(new TypeError("Failed to fetch"));
    const abortErr = new Error("Aborted");
    abortErr.name = "AbortError";
    const timeoutErr = mapNewsletterErrorMessage(abortErr);

    assert.match(rateLimited, /too many attempts/i);
    assert.match(tooLarge, /too long|shorten/i);
    assert.match(invalidEmail, /valid email/i);
    assert.match(recaptchaMissing, /could not load|script blocker/i);
    assert.match(recaptchaFail, /security verification failed/i);
    assert.match(notEnabled, /currently unavailable/i);
    assert.match(unavailable, /temporarily unavailable/i);
    assert.match(serverErr, /server error/i);
    assert.match(networkErr, /reach the server|connection/i);
    assert.equal(timeoutErr, networkErr);

    // Every error class maps to a distinct specific message (never collapsed to "Something went wrong").
    const allMessages = [
      rateLimited,
      tooLarge,
      invalidEmail,
      recaptchaMissing,
      recaptchaFail,
      notEnabled,
      unavailable,
      serverErr,
      networkErr,
    ];
    assert.equal(new Set(allMessages).size, allMessages.length);
    for (const msg of allMessages) {
      assert.doesNotMatch(msg, /something went wrong/i);
    }
  });
});

describe("newsletter consent disclosure wording version parity", () => {
  it("pins rendered disclosure copy to the blog-newsletter-v1 record so copy edits force a version bump", () => {
    assert.equal(NEWSLETTER_CONSENT_WORDING_VERSION, "blog-newsletter-v1");
    assert.equal(NEWSLETTER_PRIVACY_POLICY_URL, "https://keploy.io/legal/privacy-policy");

    const rendered = formatRenderedNewsletterDisclosure();
    assert.equal(
      rendered,
      NEWSLETTER_CONSENT_WORDING_BY_VERSION[NEWSLETTER_CONSENT_WORDING_VERSION]
    );
    assert.equal(
      rendered,
      "To get the latest blogs and updates straight to your inbox. *We won't spam you — one email a month. Unsubscribe anytime. Privacy Policy (https://keploy.io/legal/privacy-policy)"
    );

    // Ensure the SubscribeNewsletter component renders those exact versioned constants
    // and never hardcodes the old redirecting /privacy-policy URL.
    const componentSrc = fs.readFileSync(
      path.resolve(process.cwd(), "components/subscribe-newsletter.tsx"),
      "utf8"
    );
    for (const symbol of [
      "NEWSLETTER_DISCLOSURE_HEADLINE",
      "NEWSLETTER_DISCLOSURE_FOOTER_PREFIX",
      "NEWSLETTER_DISCLOSURE_FOOTER_STRONG",
      "NEWSLETTER_DISCLOSURE_FOOTER_SUFFIX",
      "NEWSLETTER_PRIVACY_LINK_TEXT",
      "NEWSLETTER_PRIVACY_POLICY_URL",
    ]) {
      assert.ok(
        componentSrc.includes(symbol),
        `components/subscribe-newsletter.tsx must render ${symbol} so disclosure changes bump ${NEWSLETTER_CONSENT_WORDING_VERSION}`
      );
    }
    assert.equal(
      componentSrc.includes("https://keploy.io/privacy-policy"),
      false,
      "components/subscribe-newsletter.tsx must use canonical https://keploy.io/legal/privacy-policy"
    );
    // Sanity check exported pieces are non-empty.
    assert.ok(NEWSLETTER_DISCLOSURE_HEADLINE.length > 0);
    assert.ok(NEWSLETTER_DISCLOSURE_FOOTER_PREFIX.length > 0);
    assert.ok(NEWSLETTER_DISCLOSURE_FOOTER_STRONG.length > 0);
    assert.ok(NEWSLETTER_DISCLOSURE_FOOTER_SUFFIX.length > 0);
    assert.ok(NEWSLETTER_PRIVACY_LINK_TEXT.length > 0);
  });
});
