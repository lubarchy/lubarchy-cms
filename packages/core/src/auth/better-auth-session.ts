import { createHmac, timingSafeEqual } from "node:crypto";
import { CoreUnauthorizedError } from "../errors.js";

export const BETTER_AUTH_COOKIE_NAMES = [
  "__Secure-better-auth.session_token",
  "better-auth.session_token",
] as const;

export function parseCookieHeader(cookieHeader: string | undefined): Map<string, string> {
  const cookies = new Map<string, string>();
  if (!cookieHeader) return cookies;

  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const name = part.slice(0, idx).trim();
    const rawValue = part.slice(idx + 1).trim();
    if (!name) continue;
    cookies.set(name, rawValue);
  }
  return cookies;
}

export function signBetterAuthCookieValue(rawToken: string, secret: string): string {
  const signature = createHmac("sha256", secret).update(rawToken, "utf8").digest("base64");
  return encodeURIComponent(`${rawToken}.${signature}`);
}

export function extractAndVerifyBetterAuthSessionToken(
  cookieHeader: string | undefined,
  secret: string,
): string | null {
  const cookies = parseCookieHeader(cookieHeader);
  let encodedValue: string | undefined;

  for (const name of BETTER_AUTH_COOKIE_NAMES) {
    const value = cookies.get(name);
    if (value !== undefined) {
      encodedValue = value;
      break;
    }
  }

  if (encodedValue === undefined) {
    return null;
  }

  let decoded: string;
  try {
    decoded = decodeURIComponent(encodedValue);
  } catch {
    throw new CoreUnauthorizedError("Malformed session cookie encoding");
  }

  const sepIdx = decoded.lastIndexOf(".");
  if (sepIdx <= 0 || sepIdx === decoded.length - 1) {
    throw new CoreUnauthorizedError("Malformed session cookie format");
  }

  const rawToken = decoded.slice(0, sepIdx);
  const providedSigBase64 = decoded.slice(sepIdx + 1);

  const expectedSig = createHmac("sha256", secret).update(rawToken, "utf8").digest();
  let providedSig: Buffer;
  try {
    providedSig = Buffer.from(providedSigBase64, "base64");
  } catch {
    throw new CoreUnauthorizedError("Malformed session cookie signature");
  }

  if (
    providedSig.toString("base64") !== providedSigBase64 ||
    expectedSig.length !== providedSig.length ||
    !timingSafeEqual(expectedSig, providedSig)
  ) {
    throw new CoreUnauthorizedError("Invalid session cookie signature");
  }

  return rawToken;
}
