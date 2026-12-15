export const DEFAULT_NEWSLETTER_ENDPOINT = "https://api.keploy.io/public/newsletter";

export const NEWSLETTER_CONSENT_WORDING_VERSION = "blog-newsletter-v1";
export const NEWSLETTER_PRIVACY_POLICY_URL = "https://keploy.io/legal/privacy-policy";
export const NEWSLETTER_DISCLOSURE_HEADLINE =
  "To get the latest blogs and updates straight to your inbox.";
export const NEWSLETTER_DISCLOSURE_FOOTER_PREFIX = "*";
export const NEWSLETTER_DISCLOSURE_FOOTER_STRONG = "We won't spam you";
export const NEWSLETTER_DISCLOSURE_FOOTER_SUFFIX = " — one email a month. Unsubscribe anytime.";
export const NEWSLETTER_PRIVACY_LINK_TEXT = "Privacy Policy";

/**
 * Exact rendered consent disclosure text recorded in api-server's
 * models.NewsletterConsentWordings keyed by consent_wording_version.
 * Changing the form disclosure copy requires bumping the version identifier
 * in both keploy/blog-website and keploy/api-server.
 */
export const NEWSLETTER_CONSENT_WORDING_BY_VERSION = {
  "blog-newsletter-v1":
    "To get the latest blogs and updates straight to your inbox. *We won't spam you — one email a month. Unsubscribe anytime. Privacy Policy (https://keploy.io/legal/privacy-policy)",
} as const;

export function formatRenderedNewsletterDisclosure(): string {
  return `${NEWSLETTER_DISCLOSURE_HEADLINE} ${NEWSLETTER_DISCLOSURE_FOOTER_PREFIX}${NEWSLETTER_DISCLOSURE_FOOTER_STRONG}${NEWSLETTER_DISCLOSURE_FOOTER_SUFFIX} ${NEWSLETTER_PRIVACY_LINK_TEXT} (${NEWSLETTER_PRIVACY_POLICY_URL})`;
}

export class NewsletterSubscribeError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    Object.setPrototypeOf(this, new.target.prototype);
    this.name = "NewsletterSubscribeError";
    this.status = status;
    this.code = code;
  }
}

/**
 * Resolves the public newsletter signup endpoint without requiring a Vercel
 * env change when NEXT_PUBLIC_NEWS_LETTER_SUBSCRIPTION_URL is unset or still
 * points to the legacy GraphQL `/query` path.
 */
export function resolveNewsletterEndpoint(configuredUrl?: string): string {
  const trimmed = (configuredUrl ?? "").trim();
  if (!trimmed) {
    return DEFAULT_NEWSLETTER_ENDPOINT;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return DEFAULT_NEWSLETTER_ENDPOINT;
    }
    const normalizedPath = parsed.pathname.replace(/\/+$/, "");
    if (normalizedPath === "/query") {
      parsed.pathname = "/public/newsletter";
      parsed.search = "";
      parsed.hash = "";
      return parsed.toString();
    }
    return trimmed;
  } catch {
    return DEFAULT_NEWSLETTER_ENDPOINT;
  }
}

/**
 * Maps newsletter signup HTTP/network errors to specific, actionable
 * user-facing messages instead of collapsing every failure to a generic line.
 */
export function mapNewsletterErrorMessage(error: unknown): string {
  if (error instanceof NewsletterSubscribeError) {
    const code = (error.code ?? "").trim();
    if (error.status === 429 || code === "rate_limited") {
      return "Too many attempts. Please wait a minute and try again.";
    }
    if (error.status === 413 || code === "body_too_large") {
      return "Your submission is too long. Please shorten your details and try again.";
    }
    if (error.status === 400) {
      if (code === "invalid_email" || code === "email_required") {
        return "Please enter a valid email address.";
      }
      if (code === "invalid_field") {
        const msg = error.message.toLowerCase();
        if (msg.includes("fullname") || msg.includes("full name")) {
          return "Full name contains unsupported characters. Please check and try again.";
        }
        if (msg.includes("company")) {
          return "Company name contains unsupported characters. Please check and try again.";
        }
        if (msg.includes("message")) {
          return "Message contains unsupported characters. Please check and try again.";
        }
        return "One of the fields contains unsupported characters. Please check your details and try again.";
      }
      if (code === "field_too_long") {
        return "One of the fields is too long. Please shorten it and try again.";
      }
      if (code === "recaptcha_token_missing") {
        return "Security verification could not load. Please disable script blockers or refresh the page and try again.";
      }
      if (code.startsWith("recaptcha_")) {
        return "Security verification failed. Please wait a moment and try again.";
      }
      return "Please check your details and try again.";
    }
    if (error.status === 501 || code === "FEATURE_NOT_ENABLED") {
      return "Newsletter signups are currently unavailable. Please try again later.";
    }
    if (
      error.status === 503 ||
      code === "storage_error" ||
      code === "verification_unavailable"
    ) {
      return "Subscription service is temporarily unavailable. Please try again in a moment.";
    }
    if (error.status >= 500) {
      return "We couldn't complete your subscription due to a server error. Please try again shortly.";
    }
  }

  if (error instanceof Error) {
    if (error.name === "AbortError" || error instanceof TypeError) {
      return "Could not reach the server. Check your connection and try again.";
    }
  }

  return "Subscription could not be confirmed. Please try again.";
}
