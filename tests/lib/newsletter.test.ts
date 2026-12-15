import { describe, it } from "node:test";
import assert from "node:assert/strict";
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

  it("maps all recaptcha_* rejection codes, 400 invalid_field variants, and 200 without subscribed:true", () => {
    const recaptchaCodes = [
      "recaptcha_token_expired",
      "recaptcha_token_already_used",
      "recaptcha_token_malformed",
      "recaptcha_action_mismatch",
      "recaptcha_hostname_not_allowed",
      "recaptcha_verification_failed",
    ];
    for (const code of recaptchaCodes) {
      const msg = mapNewsletterErrorMessage(
        new NewsletterSubscribeError("failed", 400, code)
      );
      assert.match(msg, /security verification failed/i, `code=${code}`);
    }

    const badName = mapNewsletterErrorMessage(
      new NewsletterSubscribeError("fullName contains unsupported characters", 400, "invalid_field")
    );
    const badCompany = mapNewsletterErrorMessage(
      new NewsletterSubscribeError("company contains unsupported characters", 400, "invalid_field")
    );
    const badMessage = mapNewsletterErrorMessage(
      new NewsletterSubscribeError("message contains unsupported characters", 400, "invalid_field")
    );
    const badGeneric = mapNewsletterErrorMessage(
      new NewsletterSubscribeError("unknown field invalid", 400, "invalid_field")
    );
    assert.match(badName, /full name/i);
    assert.match(badCompany, /company name/i);
    assert.match(badMessage, /message/i);
    assert.match(badGeneric, /unsupported characters/i);
    assert.equal(new Set([badName, badCompany, badMessage, badGeneric]).size, 4);

    // HTTP 200 without subscribed:true passes null to mapNewsletterErrorMessage.
    const unconfirmed = mapNewsletterErrorMessage(null);
    assert.match(unconfirmed, /could not be confirmed/i);
  });
});

describe("newsletter consent disclosure wording version parity", () => {
  it("pins disclosure helper copy to the blog-newsletter-v1 record so copy edits force a version bump", () => {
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
    assert.ok(NEWSLETTER_DISCLOSURE_HEADLINE.length > 0);
    assert.ok(NEWSLETTER_DISCLOSURE_FOOTER_PREFIX.length > 0);
    assert.ok(NEWSLETTER_DISCLOSURE_FOOTER_STRONG.length > 0);
    assert.ok(NEWSLETTER_DISCLOSURE_FOOTER_SUFFIX.length > 0);
    assert.ok(NEWSLETTER_PRIVACY_LINK_TEXT.length > 0);
  });
});
