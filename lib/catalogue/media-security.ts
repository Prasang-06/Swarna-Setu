/**
 * Product media security validation and tenant path scoping (Module 05B).
 * Prevents SSRF/scheme injection, directory traversal, KYC path aliasing, and cross-shop image linking.
 */

const MEDIA_EXTENSION_PATTERN = /\.(jpg|jpeg|png|webp)$/i;
const SAFE_EXTERNAL_HOSTS = new Set<string>(["images.unsplash.com"]);

function getAllowedExternalHosts(): Set<string> {
  const hosts = new Set<string>(SAFE_EXTERNAL_HOSTS);
  const envHosts = process.env.ALLOWED_MEDIA_HOSTS;
  if (envHosts && typeof envHosts === "string") {
    for (const part of envHosts.split(",")) {
      const clean = part.trim().toLowerCase();
      if (clean) hosts.add(clean);
    }
  }
  return hosts;
}

export function isOwnedProductMediaObjectPath(
  shopId: string,
  productId: string,
  storagePath: string
): string | null {
  if (!storagePath || typeof storagePath !== "string") return null;
  if (storagePath.includes("..") || storagePath.includes("\\")) return null;
  const escapedShop = shopId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const escapedProd = productId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(
    `^/api/media/(shops/${escapedShop}/products/${escapedProd}/[a-zA-Z0-9._-]+\\.(jpg|jpeg|png|webp))$`,
    "i"
  );
  const match = storagePath.trim().match(pattern);
  return match?.[1] ?? null;
}

export function validateProductImageAttachment(
  shopId: string,
  productId: string,
  storagePath: string
): { valid: boolean; normalizedPath?: string; message?: string } {
  if (!storagePath || typeof storagePath !== "string") {
    return { valid: false, message: "Media storage path is required." };
  }

  const trimmed = storagePath.trim();
  if (!trimmed || trimmed.length > 1000) {
    return { valid: false, message: "Media storage path is empty or too long." };
  }

  if (
    trimmed.includes("..") ||
    trimmed.includes("\\") ||
    /[\u0000-\u001F\u007F]/.test(trimmed)
  ) {
    return { valid: false, message: "Media storage path contains disallowed characters or traversal." };
  }

  if (/^(javascript|data|vbscript|file|blob|http):/i.test(trimmed)) {
    return { valid: false, message: "Unsupported or insecure media URL scheme." };
  }

  if (trimmed.startsWith("/api/kyc/") || /^shops\/.+\/kyc\//i.test(trimmed)) {
    return { valid: false, message: "Private KYC documents cannot be attached as product imagery." };
  }

  if (trimmed.startsWith("/api/media/")) {
    const ownedObjectPath = isOwnedProductMediaObjectPath(shopId, productId, trimmed);
    if (!ownedObjectPath) {
      return {
        valid: false,
        message: "Media asset path does not belong to the authorized showroom product boundary.",
      };
    }
    return { valid: true, normalizedPath: `/api/media/${ownedObjectPath}` };
  }

  if (trimmed.startsWith("https://")) {
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      return { valid: false, message: "Invalid HTTPS image URL." };
    }

    if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
      return { valid: false, message: "External image URLs must use clean HTTPS without credentials." };
    }

    const host = parsed.hostname.toLowerCase();
    const allowedHosts = getAllowedExternalHosts();
    if (!allowedHosts.has(host)) {
      return {
        valid: false,
        message:
          "External image host is not allowlisted. Upload images directly to the showroom gallery.",
      };
    }

    return { valid: true, normalizedPath: parsed.toString() };
  }

  // Disallow arbitrary relative paths or untrusted prefixes
  if (!MEDIA_EXTENSION_PATTERN.test(trimmed)) {
    return {
      valid: false,
      message: "Media path must reference an uploaded showroom asset (/api/media/...) or allowlisted HTTPS URL.",
    };
  }

  return {
    valid: false,
    message: "Media path must use /api/media/shops/{shopId}/products/{productId}/... or allowlisted HTTPS.",
  };
}

export function hasValidImageMagicBytes(bytes: Uint8Array, mime: string): boolean {
  if (bytes.length < 12) return false;
  if (mime === "image/jpeg") {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mime === "image/png") {
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  }
  if (mime === "image/webp") {
    const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
    const webp = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
    return riff === "RIFF" && webp === "WEBP";
  }
  return false;
}

