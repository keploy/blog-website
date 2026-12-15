import { resolveNewsletterEndpoint } from "../lib/newsletter";

export const newsLetterSubscriptionUrl = resolveNewsletterEndpoint(
  process.env.NEXT_PUBLIC_NEWS_LETTER_SUBSCRIPTION_URL
);
