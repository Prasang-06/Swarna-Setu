const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/;

/**
 * Validates public/stored image URLs before passing to `<img src>`, CSS `url(...)`,
 * or OpenGraph/meta tags.
 * Allows single-slash app-relative paths (e.g. `/api/media/...`, `/images/...`) and
 * credential-free `http:` / `https:` URLs. Rejects `javascript:`, `data:`, `vbscript:`,
 * protocol-relative `//`, backslashes, `..` traversal, control chars, and credentials.
 */
export function sanitizePublicMediaUrl(
  rawUrl: unknown,
  fallback: string | null = null
): string | null {
  if (typeof rawUrl !== "string") return fallback;
  const trimmed = rawUrl.trim();
  if (!trimmed || CONTROL_CHAR_REGEX.test(trimmed)) return fallback;

  if (trimmed.startsWith("/")) {
    if (
      trimmed.startsWith("//") ||
      trimmed.includes("\\") ||
      trimmed.includes("..") ||
      /^\/(https?:|javascript:|data:|vbscript:|file:)/i.test(trimmed)
    ) {
      return fallback;
    }
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
      parsed.username !== "" ||
      parsed.password !== ""
    ) {
      return fallback;
    }
    return parsed.toString();
  } catch {
    return fallback;
  }
}

/**
 * Validates external showroom website URLs before rendering `<a href>` links so
 * `javascript:`, `data:`, relative paths, and embedded-credential URLs are blocked.
 */
export function sanitizeExternalWebsiteUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || CONTROL_CHAR_REGEX.test(trimmed)) return null;

  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
      parsed.username !== "" ||
      parsed.password !== ""
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

