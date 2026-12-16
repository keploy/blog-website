import { NextResponse, type NextRequest } from "next/server";
import {
  CONSENT_MODE_COOKIE,
  DNT_COOKIE,
  SEC_GPC_COOKIE,
  UPSTREAM_CONSENT_MODE_HEADER,
  readCookieValues,
  readRawCookieValues,
  resolveConsentModeFromHeaders,
  resolveCookieOptInRegions,
} from "./lib/cookie-consent";

const NO_STORE_CACHE_CONTROL = "private, no-store, no-cache, must-revalidate";

export function isNextDataRequest(
  request: Pick<NextRequest, "headers" | "nextUrl" | "url"> & { method?: string }
): boolean {
  if (request.headers.has("x-nextjs-data")) return true;
  if (
    request.headers.has("rsc") ||
    request.headers.has("next-router-prefetch") ||
    request.headers.has("next-router-state-tree")
  ) {
    return true;
  }
  const secFetchDest = request.headers.get("sec-fetch-dest")?.toLowerCase();
  if (secFetchDest && secFetchDest !== "document") return true;
  const nextUrl = request.nextUrl as { pathname?: string; buildId?: string } | undefined;
  if (typeof nextUrl?.buildId === "string" && nextUrl.buildId.length > 0) return true;
  if (typeof nextUrl?.pathname === "string" && nextUrl.pathname.includes("/_next/data/")) {
    return true;
  }
  if (typeof request.url === "string" && request.url.includes("/_next/data/")) return true;
  return false;
}

async function isTrustedCloudFrontRequest(headers: Pick<Headers, "get">): Promise<boolean> {
  const expected = process.env.CLOUDFRONT_ORIGIN_SECRET;
  const provided = headers.get("x-keploy-origin-secret");
  if (!expected || !provided) return false;
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return false;

  const encoder = new TextEncoder();
  const [expectedDigest, providedDigest] = await Promise.all([
    subtle.digest("SHA-256", encoder.encode(expected)),
    subtle.digest("SHA-256", encoder.encode(provided)),
  ]);
  const a = new Uint8Array(expectedDigest);
  const b = new Uint8Array(providedDigest);
  if (a.length !== b.length) return false;

  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

function isSecureRequest(request: NextRequest): boolean {
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  if (forwardedProto) {
    return forwardedProto === "https";
  }
  return request.nextUrl?.protocol === "https:";
}

export async function middleware(request: NextRequest) {
  const response = NextResponse.next();

  // Only GET page document responses should manage consent/privacy cookies;
  // Next.js data fetches (/blog/_next/data/*.json, x-nextjs-data, or HEAD prefetches)
  // must never overwrite consent cookies.
  const isGet = !request.method || request.method.toUpperCase() === "GET";
  if (isGet && !isNextDataRequest(request)) {
    const hasUpstreamWriter = request.headers.get(UPSTREAM_CONSENT_MODE_HEADER) !== null;
    const hasSecGPC = request.headers.get("sec-gpc")?.trim() === "1";
    const hasDnt = request.headers.get("dnt")?.trim() === "1";

    if (!hasUpstreamWriter) {
      const optInRegions = resolveCookieOptInRegions();
      const trustedCloudFront =
        optInRegions === "EEA_UK_CH"
          ? await isTrustedCloudFrontRequest(request.headers)
          : false;
      const mode = resolveConsentModeFromHeaders(request.headers, {
        trustedCloudFront,
        optInRegions,
      });
      const secure = isSecureRequest(request);
      const cookieHeader = request.headers.get("cookie") ?? "";
      const incomingModeValues = readRawCookieValues(cookieHeader, CONSENT_MODE_COOKIE);

      // Write keploy_consent_mode ONLY when hit directly (no upstream writer) AND
      // incoming cookie is absent, differs, malformed, or has duplicates.
      const incomingMatchesMode =
        incomingModeValues.length === 1 && incomingModeValues[0] === mode;
      if (!incomingMatchesMode) {
        response.cookies.set(CONSENT_MODE_COOKIE, mode, {
          path: "/",
          sameSite: "lax",
          httpOnly: false,
          secure,
        });
      }

      // Mirror Sec-GPC / DNT headers for standalone / preview hits so client-side
      // marketingOptOutSignal() sees HTTP privacy signals even when JS getters are unset.
      const incomingGpcValues = readCookieValues(cookieHeader, SEC_GPC_COOKIE);
      if (hasSecGPC && !(incomingGpcValues.length === 1 && incomingGpcValues[0] === "1")) {
        response.cookies.set(SEC_GPC_COOKIE, "1", {
          path: "/",
          sameSite: "lax",
          httpOnly: false,
          secure,
        });
      } else if (!hasSecGPC && incomingGpcValues.length > 0) {
        response.cookies.set(SEC_GPC_COOKIE, "", {
          path: "/",
          maxAge: 0,
          sameSite: "lax",
          httpOnly: false,
          secure,
        });
      }

      const incomingDntValues = readCookieValues(cookieHeader, DNT_COOKIE);
      if (hasDnt && !(incomingDntValues.length === 1 && incomingDntValues[0] === "1")) {
        response.cookies.set(DNT_COOKIE, "1", {
          path: "/",
          sameSite: "lax",
          httpOnly: false,
          secure,
        });
      } else if (!hasDnt && incomingDntValues.length > 0) {
        response.cookies.set(DNT_COOKIE, "", {
          path: "/",
          maxAge: 0,
          sameSite: "lax",
          httpOnly: false,
          secure,
        });
      }
    }

    if (hasSecGPC || hasDnt) {
      response.headers.set("Cache-Control", NO_STORE_CACHE_CONTROL);
    }
  }

  // Universal guard: any response setting cookies must never be cached by CDNs.
  if (response.cookies.getAll().length > 0) {
    response.headers.set("Cache-Control", NO_STORE_CACHE_CONTROL);
  }

  return response;
}

export const config = {
  matcher: [
    "/",
    "/((?!_next/static|_next/image|api/|favicon\\.ico|robots\\.txt|sitemap\\.xml|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|woff2?|ttf|eot|css|js|map|json|pdf|xml|txt)$).*)",
  ],
};
