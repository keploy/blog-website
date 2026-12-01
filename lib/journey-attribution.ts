const TOUCH_STRING_KEYS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'fbclid',
  'gclid',
  'fbc',
  'landing_page',
  'referrer',
] as const;

const MAX_VALUE_LENGTH = 500;
const VISITOR_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

export type JourneyTouch = Partial<Record<(typeof TOUCH_STRING_KEYS)[number], string>> & {
  ts?: number;
};

export interface JourneyAttribution {
  first?: JourneyTouch;
  last?: JourneyTouch;
  fbp?: string;
}

export interface JourneyContext {
  visitorId?: string;
  attribution?: JourneyAttribution;
}

function readCookie(cookies: string, name: string): string | undefined {
  for (const part of cookies.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim() || undefined;
  }
  return undefined;
}

function asObject(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function asTouch(value: unknown): JourneyTouch | undefined {
  const source = asObject(value);
  if (!source) return undefined;
  const touch: JourneyTouch = {};
  for (const key of TOUCH_STRING_KEYS) {
    const field = source[key];
    if (typeof field === 'string') touch[key] = field.slice(0, MAX_VALUE_LENGTH);
  }
  if (Number.isSafeInteger(source.ts)) touch.ts = source.ts as number;
  return Object.keys(touch).length > 0 ? touch : undefined;
}

function parseAttrCookie(raw: string | undefined): Record<string, unknown> | undefined {
  if (!raw) return undefined;
  try {
    return asObject(JSON.parse(decodeURIComponent(raw)));
  } catch {
    return undefined;
  }
}

export function readJourneyContext(
  cookies: string = typeof document === 'undefined' ? '' : document.cookie,
): JourneyContext {
  const context: JourneyContext = {};
  const visitorId = readCookie(cookies, 'kp_vid');
  if (visitorId && VISITOR_ID_PATTERN.test(visitorId)) context.visitorId = visitorId;

  const attribution: JourneyAttribution = {};
  const parsed = parseAttrCookie(readCookie(cookies, 'kp_attr'));
  const first = asTouch(parsed?.first);
  const last = asTouch(parsed?.last);
  if (first) attribution.first = first;
  if (last) attribution.last = last;
  const fbp = readCookie(cookies, '_fbp');
  if (fbp) attribution.fbp = fbp.slice(0, MAX_VALUE_LENGTH);
  if (Object.keys(attribution).length > 0) context.attribution = attribution;

  return context;
}
