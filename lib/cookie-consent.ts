export const CONSENT_STORAGE_KEY = "cookieConsent";
export const NOTICE_DISMISSED_STORAGE_KEY = "cookie_notice_dismissed_v1";
export const CONSENT_FORWARD_PENDING_STORAGE_KEY = "keploy_consent_forward_pending_v1";
export const CONSENT_MODE_COOKIE = "keploy_consent_mode";
export const CONSENT_CHOICE_COOKIE = "keploy_consent_choice";
export const DO_NOT_SELL_SHARE_COOKIE = "keploy_do_not_sell_share";
export const SEC_GPC_COOKIE = "keploy_sec_gpc";
export const DNT_COOKIE = "keploy_dnt";
export const UPSTREAM_CONSENT_MODE_HEADER = "x-keploy-upstream-consent-mode";
export const CONSENT_CHOICE_ENDPOINT = "/consent-choice";
export const CONSENT_CHANGE_EVENT = "keploy:cookie-consent-changed";
export const OPEN_COOKIE_PREFERENCES_EVENT = "keploy:open-cookie-preferences";
export const CONSENT_SCHEMA_VERSION = 1 as const;
export const CONSENT_TTL_DAYS = 365;
export const CONSENT_TTL_MS = CONSENT_TTL_DAYS * 24 * 60 * 60 * 1000;
export const CONSENT_COOKIE_MAX_AGE_SECONDS = 31536000;
export const REGION_UNKNOWN = "unknown";
export const DEFAULT_COOKIE_OPT_IN_REGIONS = "NONE" as const;
export const LEGACY_CUSTOM_CONSENT_VALUE = "custom";
export const CONSENT_CHOICE_REGEX = /^v1:a([01-])m([01-])f([01-])$/;

export type CookieOptInRegions = "EEA_UK_CH" | "NONE";
export type ConsentMode = "opt_in" | "opt_out";
export type OptionalConsentCategory = "analytics" | "marketing" | "functional";
export type ConsentCategory = "necessary" | OptionalConsentCategory;
export type MarketingOptOutSignal = "gpc" | "dnt" | "dnss" | null;
export type ConsentSource = "choice" | "default";

export interface OptionalConsentChoices {
  analytics: boolean;
  marketing: boolean;
  functional: boolean;
}

export interface TriStateConsentChoice {
  analytics: boolean | null;
  marketing: boolean | null;
  functional: boolean | null;
}

export interface CookieConsentPreferences extends OptionalConsentChoices {
  version: typeof CONSENT_SCHEMA_VERSION;
  necessary: true;
  updatedAt: string;
}

export interface MarketingConsentSignalPayload {
  marketingConsent: boolean;
  consentSource: ConsentSource;
  gpc: boolean;
  dnt: boolean;
}

export interface PrivacySignalOptions {
  navigator?: {
    globalPrivacyControl?: unknown;
    doNotTrack?: unknown;
    msDoNotTrack?: unknown;
  } | null;
  window?: {
    doNotTrack?: unknown;
  } | null;
  cookieHeader?: string | null;
}

export interface CategoryAllowedOptions extends PrivacySignalOptions {
  mode?: ConsentMode;
  stored?: CookieConsentPreferences | null;
  storage?: Pick<Storage, "getItem"> | null;
  optInRegions?: string | null;
}

/**
 * ISO 3166-1 alpha-2 country codes where explicit opt-in consent is required
 * before loading optional cookies and scripts: all 30 EEA member states
 * (27 EU + IS, LI, NO), EU outermost regions & special territories (AX, GF,
 * GP, MF, MQ, RE, YT), the United Kingdom (GB), and Switzerland (CH).
 */
export const OPT_IN_COUNTRIES: readonly string[] = [
  // EEA Countries (27 EU + IS, LI, NO)
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE",
  "GR", "HU", "IS", "IE", "IT", "LV", "LI", "LT", "LU", "MT", "NL",
  "NO", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
  // EU Outermost Regions & Special Territories (GDPR / EEA scope)
  "AX", "GF", "GP", "MF", "MQ", "RE", "YT",
  // UK
  "GB",
  // Switzerland
  "CH",
];

const OPT_IN_COUNTRY_SET: ReadonlySet<string> = new Set(OPT_IN_COUNTRIES);

export const ASSIGNED_ISO_ALPHA2_COUNTRIES: ReadonlySet<string> = new Set([
  "AD", "AE", "AF", "AG", "AI", "AL", "AM", "AO", "AQ", "AR", "AS", "AT", "AU", "AW", "AX", "AZ",
  "BA", "BB", "BD", "BE", "BF", "BG", "BH", "BI", "BJ", "BL", "BM", "BN", "BO", "BQ", "BR", "BS",
  "BT", "BV", "BW", "BY", "BZ", "CA", "CC", "CD", "CF", "CG", "CH", "CI", "CK", "CL", "CM", "CN",
  "CO", "CR", "CU", "CV", "CW", "CX", "CY", "CZ", "DE", "DJ", "DK", "DM", "DO", "DZ", "EC", "EE",
  "EG", "EH", "ER", "ES", "ET", "FI", "FJ", "FK", "FM", "FO", "FR", "GA", "GB", "GD", "GE", "GF",
  "GG", "GH", "GI", "GL", "GM", "GN", "GP", "GQ", "GR", "GS", "GT", "GU", "GW", "GY", "HK", "HM",
  "HN", "HR", "HT", "HU", "ID", "IE", "IL", "IM", "IN", "IO", "IQ", "IR", "IS", "IT", "JE", "JM",
  "JO", "JP", "KE", "KG", "KH", "KI", "KM", "KN", "KP", "KR", "KW", "KY", "KZ", "LA", "LB", "LC",
  "LI", "LK", "LR", "LS", "LT", "LU", "LV", "LY", "MA", "MC", "MD", "ME", "MF", "MG", "MH", "MK",
  "ML", "MM", "MN", "MO", "MP", "MQ", "MR", "MS", "MT", "MU", "MV", "MW", "MX", "MY", "MZ", "NA",
  "NC", "NE", "NF", "NG", "NI", "NL", "NO", "NP", "NR", "NU", "NZ", "OM", "PA", "PE", "PF", "PG",
  "PH", "PK", "PL", "PM", "PN", "PR", "PS", "PT", "PW", "PY", "QA", "RE", "RO", "RS", "RU", "RW",
  "SA", "SB", "SC", "SD", "SE", "SG", "SH", "SI", "SJ", "SK", "SL", "SM", "SN", "SO", "SR", "SS",
  "ST", "SV", "SX", "SY", "SZ", "TC", "TD", "TF", "TG", "TH", "TJ", "TK", "TL", "TM", "TN", "TO",
  "TR", "TT", "TV", "TW", "TZ", "UA", "UG", "UM", "US", "UY", "UZ", "VA", "VC", "VE", "VG", "VI",
  "VN", "VU", "WF", "WS", "YE", "YT", "ZA", "ZM", "ZW",
]);

const MARKETING_COOKIES_STATIC: readonly string[] = [
  "_fbp",
  "_fbc",
  "_gcl_aw",
  "_gcl_dc",
  "_gcl_gb",
  "_gcl_au",
];

const ANALYTICS_COOKIES_STATIC: readonly string[] = [
  "_ga",
  "_gid",
  "_clck",
  "_clsk",
];

let mountMirrorAttempted = false;

/** Reset module-level single-shot guard (intended for unit tests only). */
export function resetConsentMirrorGuardForTests(): void {
  mountMirrorAttempted = false;
}

/**
 * Region switch resolver:
 * - Unset, null, empty string "", or "NONE" -> "NONE" (global default-on).
 * - Explicit "EEA_UK_CH" or any unexpected non-empty value -> fails closed to "EEA_UK_CH".
 */
export function resolveCookieOptInRegions(raw?: string | null): CookieOptInRegions {
  const value = raw !== undefined ? raw : process.env.NEXT_PUBLIC_COOKIE_OPT_IN_REGIONS;
  if (value === undefined || value === null || value === "" || value === "NONE") {
    return DEFAULT_COOKIE_OPT_IN_REGIONS;
  }
  return "EEA_UK_CH";
}

export function normalizeGeoCountry(countryCode: unknown): string {
  if (typeof countryCode !== "string") return REGION_UNKNOWN;
  let code = countryCode.trim().toUpperCase();
  if (code === "UK") {
    code = "GB";
  }
  if (!ASSIGNED_ISO_ALPHA2_COUNTRIES.has(code)) {
    return REGION_UNKNOWN;
  }
  return code;
}

/**
 * Detects whether a request traversed Amazon CloudFront (even on routes where
 * CloudFront intentionally omits X-Keploy-Origin-Secret, such as /blog*).
 */
export function isCloudFrontProxiedRequest(headers: Pick<Headers, "get">): boolean {
  const cfId = headers.get("x-amz-cf-id");
  if (typeof cfId === "string" && cfId.trim() !== "") {
    return true;
  }
  const via = headers.get("via");
  if (typeof via === "string" && via.toLowerCase().includes("cloudfront")) {
    return true;
  }
  return false;
}

/**
 * Read trusted platform viewer geo country.
 * - NEVER trusts spoofable cf-ipcountry.
 * - Trusts CloudFront-Viewer-Country ONLY when caller verified X-Keploy-Origin-Secret
 *   (trustedCloudFront === true); never falls through to x-vercel-ip-country when true.
 * - Fails closed (returns null) when trustedCloudFront is false AND the request arrived
 *   via CloudFront (x-amz-cf-id or Via: ... CloudFront), because Vercel populates
 *   x-vercel-ip-country from CloudFront's edge POP IP rather than the visitor IP.
 * - Otherwise trusts x-vercel-ip-country ONLY (direct Vercel preview / non-CloudFront).
 * - Fails closed (returns null) on missing, empty, or invalid country values.
 */
export function readTrustedPlatformGeoCountry(
  headers: Pick<Headers, "get">,
  options?: { trustedCloudFront?: boolean }
): string | null {
  if (options?.trustedCloudFront === true) {
    const cfViewer = headers.get("cloudfront-viewer-country");
    if (cfViewer === null) return null;
    const trimmed = cfViewer.trim();
    if (trimmed === "") return null;
    const norm = normalizeGeoCountry(trimmed);
    return norm === REGION_UNKNOWN ? null : norm;
  }

  if (isCloudFrontProxiedRequest(headers)) {
    return null;
  }

  const vercelCountry = headers.get("x-vercel-ip-country");
  if (vercelCountry === null) {
    return null;
  }
  const trimmed = vercelCountry.trim();
  if (trimmed === "") {
    return null;
  }
  const norm = normalizeGeoCountry(trimmed);
  return norm === REGION_UNKNOWN ? null : norm;
}

export function isOptInConsentCountry(countryCode: unknown): boolean {
  const norm = normalizeGeoCountry(countryCode);
  if (norm === REGION_UNKNOWN) return true;
  return OPT_IN_COUNTRY_SET.has(norm);
}

export function isCookieOptInCountry(
  countryCode: unknown,
  optInRegions?: string | null
): boolean {
  if (resolveCookieOptInRegions(optInRegions) === "NONE") {
    return false;
  }
  return isOptInConsentCountry(countryCode);
}

export function resolveConsentMode(
  countryCode: unknown,
  optInRegions?: string | null
): ConsentMode {
  return isCookieOptInCountry(countryCode, optInRegions) ? "opt_in" : "opt_out";
}

export function resolveConsentModeFromHeaders(
  headers: Pick<Headers, "get">,
  options?: { trustedCloudFront?: boolean; optInRegions?: string | null }
): ConsentMode {
  const upstream = headers.get(UPSTREAM_CONSENT_MODE_HEADER);
  if (upstream !== null && upstream.trim().toLowerCase() === "opt_in") {
    return "opt_in";
  }
  if (resolveCookieOptInRegions(options?.optInRegions) === "NONE") {
    return "opt_out";
  }
  return resolveConsentMode(
    readTrustedPlatformGeoCountry(headers, {
      trustedCloudFront: options?.trustedCloudFront,
    }),
    options?.optInRegions
  );
}

export function readCookieValues(
  cookieHeader: string | null | undefined,
  name: string
): string[] {
  if (typeof cookieHeader !== "string" || cookieHeader.trim() === "") {
    return [];
  }
  const values: string[] = [];
  const parts = cookieHeader.split(";");
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    if (key !== name) continue;
    const rawVal = part.slice(idx + 1).trim();
    try {
      values.push(decodeURIComponent(rawVal));
    } catch {
      values.push(rawVal);
    }
  }
  return values;
}

/**
 * Read raw cookie values without trimming whitespace, stripping quotes, or
 * percent-decoding (used for strict literal matching of keploy_consent_mode).
 */
export function readRawCookieValues(
  cookieHeader: string | null | undefined,
  name: string
): string[] {
  if (typeof cookieHeader !== "string" || cookieHeader === "") {
    return [];
  }
  const values: string[] = [];
  const parts = cookieHeader.split(";");
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    if (key !== name) continue;
    values.push(part.slice(idx + 1));
  }
  return values;
}

function getDocumentCookieSafe(): string | null {
  try {
    if (typeof document === "undefined") return "";
    return typeof document.cookie === "string" ? document.cookie : "";
  } catch {
    return null;
  }
}

/**
 * Duplicate-scanning fail-closed parser for keploy_consent_mode:
 * - Missing or empty -> "opt_in"
 * - Any duplicate with value !== "opt_out" -> "opt_in" (opt_in wins)
 * - Only returns "opt_out" when at least one cookie exists and ALL equal exact literal "opt_out".
 */
export function parseConsentModeCookie(cookieHeader: string | null | undefined): ConsentMode {
  const values = readRawCookieValues(cookieHeader, CONSENT_MODE_COOKIE);
  if (values.length === 0) {
    return "opt_in";
  }
  for (let i = 0; i < values.length; i++) {
    if (values[i] !== "opt_out") {
      return "opt_in";
    }
  }
  return "opt_out";
}

export function getClientConsentMode(options?: {
  cookieHeader?: string | null;
  optInRegions?: string | null;
}): ConsentMode {
  const cookieHeader =
    options?.cookieHeader !== undefined ? options.cookieHeader : getDocumentCookieSafe();
  if (cookieHeader === null) {
    return "opt_in";
  }
  const values = readRawCookieValues(cookieHeader, CONSENT_MODE_COOKIE);
  if (values.length > 0) {
    return parseConsentModeCookie(cookieHeader);
  }
  return resolveCookieOptInRegions(options?.optInRegions) === "NONE" ? "opt_out" : "opt_in";
}

function parseTriStateBit(bit: string): boolean | null {
  if (bit === "0") return false;
  if (bit === "1") return true;
  return null;
}

function formatTriStateBit(value: boolean | null): "0" | "1" | "-" {
  if (value === false) return "0";
  if (value === true) return "1";
  return "-";
}

function mergeRefusalWinsBit(
  current: boolean | null,
  incoming: boolean | null
): boolean | null {
  if (current === false || incoming === false) return false;
  if (current === true || incoming === true) return true;
  return null;
}

/**
 * Scan ALL duplicate keploy_consent_choice cookies (and keploy_do_not_sell_share)
 * with refusal-wins merging (0 beats 1 beats -).
 */
export function parseConsentChoiceCookies(
  cookieHeader: string | null | undefined
): TriStateConsentChoice {
  const merged: TriStateConsentChoice = {
    analytics: null,
    marketing: null,
    functional: null,
  };
  if (typeof cookieHeader !== "string" || cookieHeader.trim() === "") {
    return merged;
  }

  const choiceValues = readCookieValues(cookieHeader, CONSENT_CHOICE_COOKIE);
  for (let i = 0; i < choiceValues.length; i++) {
    const match = CONSENT_CHOICE_REGEX.exec(choiceValues[i]);
    if (!match) continue;
    merged.analytics = mergeRefusalWinsBit(merged.analytics, parseTriStateBit(match[1]));
    merged.marketing = mergeRefusalWinsBit(merged.marketing, parseTriStateBit(match[2]));
    merged.functional = mergeRefusalWinsBit(merged.functional, parseTriStateBit(match[3]));
  }

  const dnssValues = readCookieValues(cookieHeader, DO_NOT_SELL_SHARE_COOKIE);
  if (dnssValues.some((v) => v === "1")) {
    merged.marketing = false;
  }

  return merged;
}

export function serializeConsentChoice(choice: TriStateConsentChoice): string {
  return `v1:a${formatTriStateBit(choice.analytics)}m${formatTriStateBit(choice.marketing)}f${formatTriStateBit(choice.functional)}`;
}

/**
 * Merge a write patch onto an existing merged TriStateConsentChoice:
 * - Omitted or null fields keep the existing bit (never wipes a0 to - or 1).
 * - false always sets the bit to false (0).
 * - true sets the bit to true (1) ONLY when allowGrantOverride is true (explicit live Manage save).
 */
export function mergeConsentChoicePatch(
  existing: TriStateConsentChoice,
  patch: Partial<TriStateConsentChoice>,
  options?: { allowGrantOverride?: boolean }
): TriStateConsentChoice {
  const allowGrant = options?.allowGrantOverride === true;
  const apply = (prev: boolean | null, next: boolean | null | undefined): boolean | null => {
    if (next === undefined || next === null) return prev;
    if (next === false) return false;
    if (allowGrant) return true;
    return prev === false ? false : true;
  };
  return {
    analytics: apply(existing.analytics, patch.analytics),
    marketing: apply(existing.marketing, patch.marketing),
    functional: apply(existing.functional, patch.functional),
  };
}

export function isGlobalPrivacyControlEnabled(options?: PrivacySignalOptions): boolean {
  try {
    const nav =
      options?.navigator !== undefined
        ? options.navigator
        : typeof navigator !== "undefined"
          ? (navigator as PrivacySignalOptions["navigator"])
          : null;
    if (nav && nav.globalPrivacyControl === true) {
      return true;
    }
  } catch {
    return true;
  }

  try {
    const cookieHeader =
      options?.cookieHeader !== undefined ? options.cookieHeader : getDocumentCookieSafe();
    if (cookieHeader === null) return true;
    if (readCookieValues(cookieHeader, SEC_GPC_COOKIE).some((v) => v === "1")) {
      return true;
    }
  } catch {
    return true;
  }

  return false;
}

export function isDoNotTrackEnabled(options?: PrivacySignalOptions): boolean {
  const nav =
    options?.navigator !== undefined
      ? options.navigator
      : typeof navigator !== "undefined"
        ? (navigator as PrivacySignalOptions["navigator"])
        : null;
  const win =
    options?.window !== undefined
      ? options.window
      : typeof window !== "undefined"
        ? (window as unknown as PrivacySignalOptions["window"])
        : null;

  try {
    if (nav) {
      const dnt = nav.doNotTrack;
      if (dnt === "1" || dnt === "yes") return true;
    }
  } catch {
    return true;
  }

  try {
    if (nav) {
      const msDnt = nav.msDoNotTrack;
      if (msDnt === "1") return true;
    }
  } catch {
    return true;
  }

  try {
    if (win) {
      const winDnt = win.doNotTrack;
      if (winDnt === "1") return true;
    }
  } catch {
    return true;
  }

  try {
    const cookieHeader =
      options?.cookieHeader !== undefined ? options.cookieHeader : getDocumentCookieSafe();
    if (cookieHeader === null) return true;
    if (readCookieValues(cookieHeader, DNT_COOKIE).some((v) => v === "1")) {
      return true;
    }
  } catch {
    return true;
  }

  return false;
}

export function isDoNotSellOrShareEnabled(cookieHeader?: string | null): boolean {
  try {
    const raw = cookieHeader !== undefined ? cookieHeader : getDocumentCookieSafe();
    if (raw === null) return true;
    if (readCookieValues(raw, DO_NOT_SELL_SHARE_COOKIE).some((v) => v === "1")) {
      return true;
    }
    const merged = parseConsentChoiceCookies(raw);
    return merged.marketing === false;
  } catch {
    return true;
  }
}

/**
 * Canonical marketing opt-out signal helper (strict precedence: gpc > dnt > dnss).
 */
export function marketingOptOutSignal(options?: PrivacySignalOptions): MarketingOptOutSignal {
  if (isGlobalPrivacyControlEnabled(options)) return "gpc";
  if (isDoNotTrackEnabled(options)) return "dnt";
  if (isDoNotSellOrShareEnabled(options?.cookieHeader)) return "dnss";
  return null;
}

/**
 * Returns true when browser GPC or DNT is active (used by KeployUICapture pre-import gate).
 */
export function isPrivacySignalEnabled(options?: PrivacySignalOptions): boolean {
  return isGlobalPrivacyControlEnabled(options) || isDoNotTrackEnabled(options);
}

/**
 * Parse localStorage["cookieConsent"] v1 JSON.
 * Refusals (any optional category === false) NEVER TTL-expire (>365d stays OFF).
 * All-true grants expire after CONSENT_TTL_DAYS (365 days).
 */
export function parseStoredConsent(
  raw: string | null | undefined,
  nowMs: number = Date.now()
): CookieConsentPreferences | null {
  if (typeof raw !== "string" || raw.trim() === "") return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const rec = parsed as Record<string, unknown>;
    if (
      rec.version !== CONSENT_SCHEMA_VERSION ||
      rec.necessary !== true ||
      typeof rec.analytics !== "boolean" ||
      typeof rec.marketing !== "boolean" ||
      typeof rec.functional !== "boolean" ||
      typeof rec.updatedAt !== "string" ||
      rec.updatedAt.trim() === ""
    ) {
      return null;
    }
    const updatedAtMs = Date.parse(rec.updatedAt);
    if (!Number.isFinite(updatedAtMs)) {
      return null;
    }
    const hasAnyRefusal = !rec.analytics || !rec.marketing || !rec.functional;
    if (!hasAnyRefusal && nowMs - updatedAtMs > CONSENT_TTL_MS) {
      return null;
    }
    return {
      version: CONSENT_SCHEMA_VERSION,
      necessary: true,
      analytics: rec.analytics,
      marketing: rec.marketing,
      functional: rec.functional,
      updatedAt: rec.updatedAt,
    };
  } catch {
    return null;
  }
}

export function isLegacyCustomConsent(
  storage?: Pick<Storage, "getItem"> | null
): boolean {
  try {
    const store =
      storage !== undefined
        ? storage
        : typeof window !== "undefined"
          ? window.localStorage
          : null;
    if (!store) return false;
    const raw = store.getItem(CONSENT_STORAGE_KEY);
    return typeof raw === "string" && raw.trim() === LEGACY_CUSTOM_CONSENT_VALUE;
  } catch {
    return false;
  }
}

export function readStoredConsent(
  storage?: Pick<Storage, "getItem"> | null,
  nowMs?: number
): CookieConsentPreferences | null {
  try {
    const store =
      storage !== undefined
        ? storage
        : typeof window !== "undefined"
          ? window.localStorage
          : null;
    if (!store) return null;
    return parseStoredConsent(store.getItem(CONSENT_STORAGE_KEY), nowMs);
  } catch {
    return null;
  }
}

export function isConsentForwardPending(
  storage?: Pick<Storage, "getItem"> | null
): boolean {
  try {
    const store =
      storage !== undefined
        ? storage
        : typeof window !== "undefined"
          ? window.localStorage
          : null;
    if (!store) return false;
    return store.getItem(CONSENT_FORWARD_PENDING_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setConsentForwardPending(
  pending: boolean,
  storage?: Pick<Storage, "setItem"> & { removeItem?: (key: string) => void } | null
): void {
  try {
    const store =
      storage !== undefined
        ? storage
        : typeof window !== "undefined"
          ? window.localStorage
          : null;
    if (!store) return;
    if (pending) {
      store.setItem(CONSENT_FORWARD_PENDING_STORAGE_KEY, "1");
    } else if (typeof store.removeItem === "function") {
      store.removeItem(CONSENT_FORWARD_PENDING_STORAGE_KEY);
    } else {
      store.setItem(CONSENT_FORWARD_PENDING_STORAGE_KEY, "");
    }
  } catch {
    // Ignore storage write errors
  }
}

export function isNoticeDismissed(
  storage?: Pick<Storage, "getItem"> | null
): boolean {
  try {
    const store =
      storage !== undefined
        ? storage
        : typeof window !== "undefined"
          ? window.localStorage
          : null;
    if (!store) return false;
    return store.getItem(NOTICE_DISMISSED_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Dismiss the opt-out notice banner ("OK"):
 * Writes ONLY localStorage["cookie_notice_dismissed_v1"] = "1".
 * NEVER writes cookieConsent or keploy_consent_choice.
 */
export function dismissCookieNotice(
  storage?: Pick<Storage, "setItem"> | null
): void {
  try {
    const store =
      storage !== undefined
        ? storage
        : typeof window !== "undefined"
          ? window.localStorage
          : null;
    if (store) {
      store.setItem(NOTICE_DISMISSED_STORAGE_KEY, "1");
    }
  } catch {
    // Ignore storage write errors
  }
}

export function shouldShowCookieBanner(options?: {
  mode?: ConsentMode;
  storage?: Pick<Storage, "getItem"> | null;
  cookieHeader?: string | null;
  optInRegions?: string | null;
}): boolean {
  if (isLegacyCustomConsent(options?.storage)) {
    return true;
  }
  const stored = readStoredConsent(options?.storage);
  if (stored !== null) {
    return false;
  }
  const cookieHeader =
    options?.cookieHeader !== undefined ? options.cookieHeader : getDocumentCookieSafe();
  const cookieChoice = parseConsentChoiceCookies(cookieHeader);
  if (
    cookieChoice.analytics !== null &&
    cookieChoice.marketing !== null &&
    cookieChoice.functional !== null
  ) {
    return false;
  }
  const mode =
    options?.mode ??
    getClientConsentMode({
      cookieHeader: options?.cookieHeader,
      optInRegions: options?.optInRegions,
    });
  if (mode === "opt_out" && isNoticeDismissed(options?.storage)) {
    return false;
  }
  return true;
}

export function hasRevokedAnyCategory(
  previous: OptionalConsentChoices,
  next: OptionalConsentChoices
): boolean {
  return (
    (previous.analytics && !next.analytics) ||
    (previous.marketing && !next.marketing) ||
    (previous.functional && !next.functional)
  );
}

export function getSharedCookieDomain(hostname?: string): string | null {
  const host = (
    hostname ??
    (typeof window !== "undefined" ? window.location.hostname : "")
  )
    .trim()
    .toLowerCase();
  if (host === "staging.keploy.io" || host.endsWith(".staging.keploy.io")) {
    return ".staging.keploy.io";
  }
  if (host === "keploy.io" || host.endsWith(".keploy.io")) {
    return ".keploy.io";
  }
  return null;
}

function isHttpsContext(secureOverride?: boolean): boolean {
  if (typeof secureOverride === "boolean") return secureOverride;
  if (typeof window === "undefined") return false;
  return window.location.protocol === "https:";
}

function writeDocumentCookie(cookieStr: string): void {
  if (typeof document === "undefined") return;
  try {
    document.cookie = cookieStr;
  } catch {
    // Ignore cookie write errors
  }
}

/**
 * Unconditionally execute client-side host-only document.cookie clears (NO Domain)
 * for keploy_consent_choice and keploy_do_not_sell_share on every consent write.
 * Callers MUST scan duplicate cookies BEFORE invoking this helper.
 */
export function clearHostOnlyConsentCookies(options?: { secure?: boolean }): void {
  const secureAttr = isHttpsContext(options?.secure) ? "; Secure" : "";
  writeDocumentCookie(
    `${CONSENT_CHOICE_COOKIE}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax${secureAttr}`
  );
  writeDocumentCookie(
    `${DO_NOT_SELL_SHARE_COOKIE}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax${secureAttr}`
  );
}

export function expireCookieOnAllScopes(
  name: string,
  options?: { hostname?: string; secure?: boolean }
): void {
  const secureAttr = isHttpsContext(options?.secure) ? "; Secure" : "";
  const base = `${name}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax${secureAttr}`;
  writeDocumentCookie(base);
  const domain = getSharedCookieDomain(options?.hostname);
  if (domain) {
    writeDocumentCookie(`${base}; Domain=${domain}`);
  }
}

export function expireMarketingCookies(options?: {
  hostname?: string;
  secure?: boolean;
  cookieHeader?: string | null;
}): void {
  const names = new Set<string>(MARKETING_COOKIES_STATIC);
  const cookieStr =
    options?.cookieHeader !== undefined
      ? options.cookieHeader ?? ""
      : getDocumentCookieSafe() ?? "";
  if (cookieStr) {
    const parts = cookieStr.split(";");
    for (let i = 0; i < parts.length; i++) {
      const idx = parts[i].indexOf("=");
      if (idx <= 0) continue;
      const key = parts[i].slice(0, idx).trim();
      if (key.startsWith("_gcl_")) {
        names.add(key);
      }
    }
  }
  names.forEach((name) => expireCookieOnAllScopes(name, options));
}

export function expireAnalyticsCookies(options?: {
  hostname?: string;
  secure?: boolean;
  cookieHeader?: string | null;
}): void {
  const names = new Set<string>(ANALYTICS_COOKIES_STATIC);
  const cookieStr =
    options?.cookieHeader !== undefined
      ? options.cookieHeader ?? ""
      : getDocumentCookieSafe() ?? "";
  if (cookieStr) {
    const parts = cookieStr.split(";");
    for (let i = 0; i < parts.length; i++) {
      const idx = parts[i].indexOf("=");
      if (idx <= 0) continue;
      const key = parts[i].slice(0, idx).trim();
      if (key.startsWith("_ga_")) {
        names.add(key);
      }
    }
  }
  names.forEach((name) => expireCookieOnAllScopes(name, options));
}

function writeConsentChoiceFallbackCookies(
  choice: TriStateConsentChoice,
  options?: { hostname?: string; secure?: boolean; clearDnssIfGranted?: boolean }
): void {
  const secureAttr = isHttpsContext(options?.secure) ? "; Secure" : "";
  const domain = getSharedCookieDomain(options?.hostname);
  const domainAttr = domain ? `; Domain=${domain}` : "";
  const encoded = serializeConsentChoice(choice);
  writeDocumentCookie(
    `${CONSENT_CHOICE_COOKIE}=${encoded}; Path=/; Max-Age=${CONSENT_COOKIE_MAX_AGE_SECONDS}; SameSite=Lax${secureAttr}${domainAttr}`
  );
  if (choice.marketing === false) {
    writeDocumentCookie(
      `${DO_NOT_SELL_SHARE_COOKIE}=1; Path=/; Max-Age=${CONSENT_COOKIE_MAX_AGE_SECONDS}; SameSite=Lax${secureAttr}${domainAttr}`
    );
  } else if (choice.marketing === true && options?.clearDnssIfGranted) {
    expireCookieOnAllScopes(DO_NOT_SELL_SHARE_COOKIE, options);
  }
}

export async function postConsentChoice(
  patch: Partial<TriStateConsentChoice>,
  options?: {
    allowGrantOverride?: boolean;
    fetchImpl?: typeof fetch;
    hostname?: string;
    secure?: boolean;
    cookieHeader?: string | null;
    storage?: (Pick<Storage, "getItem" | "setItem"> & { removeItem?: (key: string) => void }) | null;
  }
): Promise<TriStateConsentChoice> {
  // Scan ALL duplicate cookies (including host-only variants) BEFORE clearing host-only.
  const preClearCookieHeader =
    options?.cookieHeader !== undefined
      ? options.cookieHeader
      : getDocumentCookieSafe();
  const preClearMerged = parseConsentChoiceCookies(preClearCookieHeader);
  const nextMerged = mergeConsentChoicePatch(preClearMerged, patch, {
    allowGrantOverride: options?.allowGrantOverride,
  });

  // Carry any pre-existing 0 refusal bits that are not being explicitly granted live,
  // while omitting 1/- bits so we never fabricate true.
  const requestBody: Partial<TriStateConsentChoice> = {};
  for (const cat of ["analytics", "marketing", "functional"] as const) {
    const val = patch[cat];
    if (val === false) {
      requestBody[cat] = false;
    } else if (val === true) {
      requestBody[cat] = true;
    } else if (preClearMerged[cat] === false) {
      requestBody[cat] = false;
    }
  }
  const hasAnyRefusal =
    requestBody.analytics === false ||
    requestBody.marketing === false ||
    requestBody.functional === false;

  const fetchFn = options?.fetchImpl ?? (typeof fetch === "function" ? fetch : null);
  let serverConfirmed = false;
  if (fetchFn) {
    try {
      const res = await fetchFn(CONSENT_CHOICE_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(requestBody),
      });
      if (res.ok) {
        try {
          const data = (await res.json()) as { forward?: unknown } | null;
          if (data && (data.forward === "ok" || data.forward === "none")) {
            serverConfirmed = true;
          }
        } catch {
          serverConfirmed = false;
        }
      }
    } catch {
      serverConfirmed = false;
    }
  }

  // Unconditionally clear stale host-only cookies on shared-domain hosts
  // (.keploy.io / .staging.keploy.io) AFTER fetch settles so there is never an
  // in-flight window where a refusal disappears, and on non-shared hosts
  // (localhost / preview) clear only before writing the host-only fallback so
  // we never wipe the host-only Set-Cookie a confirmed 200 response just set.
  const sharedDomain = getSharedCookieDomain(options?.hostname);
  if (sharedDomain !== null) {
    clearHostOnlyConsentCookies({ secure: options?.secure });
  }

  if (serverConfirmed) {
    setConsentForwardPending(false, options?.storage);
  } else {
    if (sharedDomain === null) {
      clearHostOnlyConsentCookies({ secure: options?.secure });
    }
    writeConsentChoiceFallbackCookies(nextMerged, {
      hostname: options?.hostname,
      secure: options?.secure,
      clearDnssIfGranted: options?.allowGrantOverride === true,
    });
    if (hasAnyRefusal) {
      setConsentForwardPending(true, options?.storage);
    }
  }

  return nextMerged;
}

export function saveConsentPreferences(
  choices: OptionalConsentChoices,
  storage?: Pick<Storage, "setItem"> | null
): CookieConsentPreferences {
  const prefs: CookieConsentPreferences = {
    version: CONSENT_SCHEMA_VERSION,
    necessary: true,
    analytics: Boolean(choices.analytics),
    marketing: Boolean(choices.marketing),
    functional: Boolean(choices.functional),
    updatedAt: new Date().toISOString(),
  };

  try {
    const store =
      storage !== undefined
        ? storage
        : typeof window !== "undefined"
          ? window.localStorage
          : null;
    if (store) {
      store.setItem(CONSENT_STORAGE_KEY, JSON.stringify(prefs));
    }
  } catch {
    // Ignore storage write errors
  }

  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(
      new CustomEvent<CookieConsentPreferences>(CONSENT_CHANGE_EVENT, { detail: prefs })
    );
  }

  return prefs;
}

export async function applyConsentChoices(
  choices: OptionalConsentChoices,
  options?: {
    storage?: (Pick<Storage, "getItem" | "setItem"> & { removeItem?: (key: string) => void }) | null;
    fetchImpl?: typeof fetch;
    hostname?: string;
    secure?: boolean;
  }
): Promise<CookieConsentPreferences> {
  const effective: OptionalConsentChoices = {
    analytics: Boolean(choices.analytics),
    marketing:
      isGlobalPrivacyControlEnabled() || isDoNotTrackEnabled()
        ? false
        : Boolean(choices.marketing),
    functional: Boolean(choices.functional),
  };

  await postConsentChoice(effective, {
    allowGrantOverride: true,
    fetchImpl: options?.fetchImpl,
    hostname: options?.hostname,
    secure: options?.secure,
    storage: options?.storage,
  });

  if (!effective.marketing || marketingOptOutSignal() !== null) {
    expireMarketingCookies({ hostname: options?.hostname, secure: options?.secure });
  }
  if (!effective.analytics) {
    expireAnalyticsCookies({ hostname: options?.hostname, secure: options?.secure });
  }

  return saveConsentPreferences(effective, options?.storage);
}

/**
 * Footer "Do Not Sell or Share My Personal Information" handler:
 * - Scans ALL duplicate cookies before clearing host-only variants
 * - Preserves pre-existing 0 refusal bits (e.g. v1:a0m1f1 -> v1:a0m0f1)
 * - Never fabricates analytics: true or functional: true
 * - Expires _fbp, _fbc, _gcl_* (leaving _ga/_ga_* untouched)
 */
export async function applyDoNotSellOrShare(options?: {
  storage?: (Pick<Storage, "getItem" | "setItem"> & { removeItem?: (key: string) => void }) | null;
  fetchImpl?: typeof fetch;
  hostname?: string;
  secure?: boolean;
  cookieHeader?: string | null;
}): Promise<{ wasMarketingAllowed: boolean; choice: TriStateConsentChoice }> {
  const wasMarketingAllowed = isAdsAllowed({
    storage: options?.storage,
    cookieHeader: options?.cookieHeader,
  });

  const existingStored = readStoredConsent(options?.storage);
  const patch: Partial<TriStateConsentChoice> = {
    marketing: false,
    ...(existingStored?.analytics === false ? { analytics: false } : {}),
    ...(existingStored?.functional === false ? { functional: false } : {}),
  };

  const choice = await postConsentChoice(patch, {
    allowGrantOverride: false,
    fetchImpl: options?.fetchImpl,
    hostname: options?.hostname,
    secure: options?.secure,
    cookieHeader: options?.cookieHeader,
    storage: options?.storage,
  });

  // Update existing v1 stored consent marketing -> false without fabricating
  // explicit grants when no v1 stored consent exists.
  if (existingStored !== null) {
    saveConsentPreferences(
      {
        analytics: existingStored.analytics,
        marketing: false,
        functional: existingStored.functional,
      },
      options?.storage
    );
  } else if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(new CustomEvent(CONSENT_CHANGE_EVENT));
  }

  expireMarketingCookies({
    hostname: options?.hostname,
    secure: options?.secure,
    cookieHeader: options?.cookieHeader,
  });

  return { wasMarketingAllowed, choice };
}

/**
 * Single-shot on-mount mirror & F3 refusal-forward retry:
 * - If keploy_consent_forward_pending_v1 === "1" (previous refusal POST saw
 *   forward: "failed", invalid/non-JSON 200, non-2xx, or network error),
 *   re-POSTs ONLY the merged refusal (0) bits on subsequent loads until
 *   POST /consent-choice returns HTTP 200 with forward: "ok" | "none".
 * - Otherwise, if localStorage["cookieConsent"] holds a refusal not yet
 *   reflected in keploy_consent_choice, fires POST /consent-choice ONCE and
 *   skips completely when the cookie already matches.
 */
export async function mirrorLocalRefusalsToCookieOnce(options?: {
  storage?: (Pick<Storage, "getItem" | "setItem"> & { removeItem?: (key: string) => void }) | null;
  cookieHeader?: string | null;
  fetchImpl?: typeof fetch;
  hostname?: string;
  secure?: boolean;
}): Promise<boolean> {
  if (mountMirrorAttempted) return false;
  const stored = readStoredConsent(options?.storage);
  const cookieHeader =
    options?.cookieHeader !== undefined ? options.cookieHeader : getDocumentCookieSafe();
  const cookieChoice = parseConsentChoiceCookies(cookieHeader);
  const pendingForward = isConsentForwardPending(options?.storage);

  if (pendingForward) {
    const mergedRefusals: Partial<TriStateConsentChoice> = {};
    if (cookieChoice.analytics === false || stored?.analytics === false) {
      mergedRefusals.analytics = false;
    }
    if (cookieChoice.marketing === false || stored?.marketing === false) {
      mergedRefusals.marketing = false;
    }
    if (cookieChoice.functional === false || stored?.functional === false) {
      mergedRefusals.functional = false;
    }
    if (Object.keys(mergedRefusals).length === 0) {
      setConsentForwardPending(false, options?.storage);
      return false;
    }
    mountMirrorAttempted = true;
    await postConsentChoice(mergedRefusals, {
      allowGrantOverride: false,
      fetchImpl: options?.fetchImpl,
      hostname: options?.hostname,
      secure: options?.secure,
      cookieHeader,
      storage: options?.storage,
    });
    return true;
  }

  if (!stored) return false;

  const missingRefusals: Partial<TriStateConsentChoice> = {};
  if (stored.analytics === false && cookieChoice.analytics !== false) {
    missingRefusals.analytics = false;
  }
  if (stored.marketing === false && cookieChoice.marketing !== false) {
    missingRefusals.marketing = false;
  }
  if (stored.functional === false && cookieChoice.functional !== false) {
    missingRefusals.functional = false;
  }

  if (Object.keys(missingRefusals).length === 0) {
    return false;
  }

  mountMirrorAttempted = true;
  await postConsentChoice(missingRefusals, {
    allowGrantOverride: false,
    fetchImpl: options?.fetchImpl,
    hostname: options?.hostname,
    secure: options?.secure,
    cookieHeader,
    storage: options?.storage,
  });
  return true;
}

export function getDefaultModalChoices(
  mode: ConsentMode,
  stored: CookieConsentPreferences | null,
  options?: PrivacySignalOptions & { storage?: Pick<Storage, "getItem"> | null }
): OptionalConsentChoices {
  const cookieHeader =
    options?.cookieHeader !== undefined ? options.cookieHeader : getDocumentCookieSafe();
  const cookieChoice = parseConsentChoiceCookies(cookieHeader);
  const legacyCustom = stored === null && isLegacyCustomConsent(options?.storage);
  const activeByDefault = legacyCustom ? false : mode === "opt_out";

  const resolve = (cat: OptionalConsentCategory): boolean => {
    if (cat === "marketing" && marketingOptOutSignal(options) !== null) {
      return false;
    }
    if (cookieChoice[cat] === false) return false;
    if (legacyCustom) return false;
    if (stored !== null && stored[cat] === false) return false;
    if (cookieChoice[cat] === true) return true;
    if (stored !== null) return stored[cat];
    return activeByDefault;
  };

  return {
    analytics: resolve("analytics"),
    marketing: resolve("marketing"),
    functional: resolve("functional"),
  };
}

export function isCategoryAllowed(
  category: ConsentCategory,
  options?: CategoryAllowedOptions
): boolean {
  if (category === "necessary") return true;

  const cookieHeader =
    options?.cookieHeader !== undefined ? options.cookieHeader : getDocumentCookieSafe();
  if (cookieHeader === null) return false;

  if (category === "marketing" && marketingOptOutSignal(options) !== null) {
    return false;
  }

  const cookieChoice = parseConsentChoiceCookies(cookieHeader);
  if (cookieChoice[category] === false) {
    return false;
  }

  const stored =
    options?.stored !== undefined
      ? options.stored
      : readStoredConsent(options?.storage);
  if (stored === null && isLegacyCustomConsent(options?.storage)) {
    return false;
  }
  if (stored !== null && stored[category] === false) {
    return false;
  }

  if (cookieChoice[category] === true) {
    return true;
  }
  if (stored !== null) {
    return Boolean(stored[category]);
  }

  const mode =
    options?.mode ??
    getClientConsentMode({
      cookieHeader: options?.cookieHeader,
      optInRegions: options?.optInRegions,
    });
  return mode === "opt_out";
}

export function isAdsAllowed(options?: CategoryAllowedOptions): boolean {
  if (marketingOptOutSignal(options) !== null) return false;
  return isCategoryAllowed("marketing", options);
}

/**
 * Explicit JSON consent + privacy signal snapshot for non-credentialed
 * /blog-mql requests.
 * - consentSource is "choice" ONLY when an explicit stored/cookie choice exists.
 * - Banner "OK" dismissal (cookie_notice_dismissed_v1) keeps consentSource "default".
 */
export function getMarketingConsentSignalPayload(
  options?: CategoryAllowedOptions
): MarketingConsentSignalPayload {
  const gpc = isGlobalPrivacyControlEnabled(options);
  const dnt = isDoNotTrackEnabled(options);
  const cookieHeader =
    options?.cookieHeader !== undefined ? options.cookieHeader : getDocumentCookieSafe();
  const cookieChoice = parseConsentChoiceCookies(cookieHeader);
  const stored =
    options?.stored !== undefined
      ? options.stored
      : readStoredConsent(options?.storage);

  const hasExplicitChoice =
    isDoNotSellOrShareEnabled(cookieHeader ?? undefined) ||
    cookieChoice.marketing !== null ||
    stored !== null;

  const marketingConsent = isAdsAllowed(options);

  return {
    marketingConsent,
    consentSource: hasExplicitChoice ? "choice" : "default",
    gpc,
    dnt,
  };
}

export function subscribeConsentChange(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onCustom = () => listener();
  const onStorage = (event: StorageEvent) => {
    if (
      event.key === null ||
      event.key === CONSENT_STORAGE_KEY ||
      event.key === NOTICE_DISMISSED_STORAGE_KEY
    ) {
      listener();
    }
  };
  window.addEventListener(CONSENT_CHANGE_EVENT, onCustom);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CONSENT_CHANGE_EVENT, onCustom);
    window.removeEventListener("storage", onStorage);
  };
}
