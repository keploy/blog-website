const VISITOR_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

export interface JourneyAttribution {
  first?: Record<string, unknown>;
  last?: Record<string, unknown>;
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

function asTouch(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function parseAttrCookie(raw: string | undefined): Record<string, unknown> | undefined {
  if (!raw) return undefined;
  try {
    return asTouch(JSON.parse(decodeURIComponent(raw)));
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
  if (fbp) attribution.fbp = fbp.slice(0, 500);
  if (Object.keys(attribution).length > 0) context.attribution = attribution;

  return context;
}
