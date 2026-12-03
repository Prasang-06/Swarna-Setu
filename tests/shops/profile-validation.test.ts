import { describe, it, expect } from "vitest";
import {
  formatOperatingHoursSummary,
  normalizeOperatingHoursForDisplay,
  normalizeOperatingHoursForForm,
  operatingHourInputSchema,
  shopProfileUpdateSchema,
  WEEK_DAY_METADATA,
  weeklyOperatingHoursSchema,
} from "@/lib/shops/profile-schemas";
import {
  buildShopBrandingObjectPath,
  detectBrandImageMagicMimeType,
  isOwnedShopBrandingObjectPath,
  MAX_ALLOWED_BRAND_MEDIA_BYTES,
  MAX_BRAND_MEDIA_BYTES,
  sanitizeBrandingFileName,
  validateBrandingImageBuffer,
} from "@/lib/shops/media-validation";

const VALID_PNG_HEADER = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const VALID_JPEG_HEADER = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
]);
const VALID_WEBP_HEADER = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x1a, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);

function buildStandardWeek(overrides?: Partial<Record<string, { isOpen: boolean; openTime?: string | null; closeTime?: string | null }>>) {
  return WEEK_DAY_METADATA.map((d) => {
    const custom = overrides?.[d.dayOfWeek];
    if (custom) {
      return {
        dayOfWeek: d.dayOfWeek,
        isOpen: custom.isOpen,
        openTime: custom.openTime ?? null,
        closeTime: custom.closeTime ?? null,
      };
    }
    if (d.dayOfWeek === "sunday") {
      return { dayOfWeek: d.dayOfWeek, isOpen: false, openTime: null, closeTime: null };
    }
    return { dayOfWeek: d.dayOfWeek, isOpen: true, openTime: "10:30", closeTime: "20:30" };
  });
}

describe("Module 04B Unit: Weekly Operating Hours & Profile Schemas", () => {
  it("normalizes and sorts all 7 days Monday..Sunday and handles closed days cleanly", () => {
    const shuffled = [...buildStandardWeek()].reverse();
    shuffled[0] = { dayOfWeek: "sunday", isOpen: false, openTime: "" as unknown as null, closeTime: "" as unknown as null };

    const parsed = weeklyOperatingHoursSchema.safeParse(shuffled);
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;

    expect(parsed.data).toHaveLength(7);
    expect(parsed.data.map((d) => d.dayOfWeek)).toEqual([
      "monday",
      "tuesday",
      "wednesday",
      "thursday",
      "friday",
      "saturday",
      "sunday",
    ]);
    expect(parsed.data.map((d) => d.dayOrder)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(parsed.data[6].isOpen).toBe(false);
    expect(parsed.data[6].openTime).toBeNull();
    expect(parsed.data[6].closeTime).toBeNull();
    expect(formatOperatingHoursSummary(parsed.data[0])).toBe("10:30 – 20:30");
    expect(formatOperatingHoursSummary(parsed.data[6])).toBe("Closed");
  });

  it("rejects missing days, duplicate days, invalid HH:mm strings, close <= open, and closed days with times", () => {
    // Missing Sunday
    const missingDay = buildStandardWeek().slice(0, 6);
    expect(weeklyOperatingHoursSchema.safeParse(missingDay).success).toBe(false);

    // Duplicate Monday replacing Sunday
    const dupDay = buildStandardWeek();
    dupDay[6] = { dayOfWeek: "monday", isOpen: true, openTime: "10:00", closeTime: "18:00" };
    expect(weeklyOperatingHoursSchema.safeParse(dupDay).success).toBe(false);

    // Invalid time format (non-zero-padded / >23h / >59m / 12h AM-PM)
    for (const badTime of ["9:30", "25:00", "10:60", "10:00 AM", "noon"]) {
      const res = operatingHourInputSchema.safeParse({
        dayOfWeek: "monday",
        isOpen: true,
        openTime: badTime,
        closeTime: "20:00",
      });
      expect(res.success).toBe(false);
    }

    // Equal open/close time
    expect(
      operatingHourInputSchema.safeParse({
        dayOfWeek: "tuesday",
        isOpen: true,
        openTime: "10:30",
        closeTime: "10:30",
      }).success
    ).toBe(false);

    // Closing earlier than opening
    expect(
      operatingHourInputSchema.safeParse({
        dayOfWeek: "wednesday",
        isOpen: true,
        openTime: "20:00",
        closeTime: "10:00",
      }).success
    ).toBe(false);

    // Closed day with explicit open/close timestamps rejected
    expect(
      operatingHourInputSchema.safeParse({
        dayOfWeek: "sunday",
        isOpen: false,
        openTime: "10:00",
        closeTime: "18:00",
      }).success
    ).toBe(false);
  });

  it("enforces strict profile validation and rejects slug/status/media-path smuggling", () => {
    const valid = shopProfileUpdateSchema.safeParse({
      displayName: "Patwa Heritage Jewellers",
      description: "Three generations of 22K temple craft in Sarafa Bazaar.",
      contactEmail: "Care@PatwaJewels.IN",
      contactPhone: "+91 98220 11223",
      website: "https://patwajewels.in",
      operatingHours: buildStandardWeek(),
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.contactEmail).toBe("care@patwajewels.in");
    }

    // Must block unknown / protected keys via .strict()
    for (const forbiddenPayload of [
      { displayName: "Hack", slug: "tampered-slug" },
      { displayName: "Hack", verificationStatus: "verified" },
      { displayName: "Hack", sellingStatus: "active" },
      { displayName: "Hack", logoObjectPath: "shops/other/branding/logo-12345678.png" },
      { displayName: "Hack", logoUrl: "https://evil.example/fake.png" },
    ]) {
      expect(shopProfileUpdateSchema.safeParse(forbiddenPayload).success).toBe(false);
    }

    // Reject javascript: website URL and invalid phone/email
    expect(
      shopProfileUpdateSchema.safeParse({ website: "javascript:alert(1)" }).success
    ).toBe(false);
    expect(
      shopProfileUpdateSchema.safeParse({ contactPhone: "123" }).success
    ).toBe(false);
    expect(
      shopProfileUpdateSchema.safeParse({ contactEmail: "not-an-email" }).success
    ).toBe(false);

    // Display vs Form normalization helpers
    expect(normalizeOperatingHoursForDisplay([])).toEqual([]);
    const formDefaults = normalizeOperatingHoursForForm(undefined);
    expect(formDefaults).toHaveLength(7);
    expect(formDefaults.every((d) => !d.isOpen && d.openTime === null && d.closeTime === null)).toBe(true);
  });
});

describe("Module 04B Unit: Branding Media Size, Magic Bytes & Tenant Path Isolation", () => {
  it("enforces strictly below 5 MB (< 5 * 1024 * 1024 bytes)", () => {
    expect(MAX_BRAND_MEDIA_BYTES).toBe(5 * 1024 * 1024);
    expect(MAX_ALLOWED_BRAND_MEDIA_BYTES).toBe(5 * 1024 * 1024 - 1);

    // Empty rejected
    const empty = validateBrandingImageBuffer({
      bytes: new Uint8Array(0),
      declaredMimeType: "image/png",
      originalFileName: "logo.png",
    });
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.code).toBe("EMPTY_FILE");

    // Exact 5 MB (5,242,880 bytes) MUST be rejected
    const exact5Mb = new Uint8Array(MAX_BRAND_MEDIA_BYTES);
    exact5Mb.set(VALID_PNG_HEADER, 0);
    const overRes = validateBrandingImageBuffer({
      bytes: exact5Mb,
      declaredMimeType: "image/png",
      originalFileName: "exact-5mb.png",
    });
    expect(overRes.ok).toBe(false);
    if (!overRes.ok) expect(overRes.code).toBe("FILE_TOO_LARGE");

    // 5 MB - 1 byte (5,242,879 bytes) passes cleanly
    const maxAllowed = new Uint8Array(MAX_ALLOWED_BRAND_MEDIA_BYTES);
    maxAllowed.set(VALID_PNG_HEADER, 0);
    const passRes = validateBrandingImageBuffer({
      bytes: maxAllowed,
      declaredMimeType: "image/png",
      originalFileName: "max-allowed.png",
    });
    expect(passRes.ok).toBe(true);
  });

  it("verifies JPEG/PNG/WebP magic signatures and blocks SVG, HTML, PDF, GIF & MIME spoofing", () => {
    expect(detectBrandImageMagicMimeType(VALID_JPEG_HEADER)).toBe("image/jpeg");
    expect(detectBrandImageMagicMimeType(VALID_PNG_HEADER)).toBe("image/png");
    expect(detectBrandImageMagicMimeType(VALID_WEBP_HEADER)).toBe("image/webp");

    // SVG spoofed with image/png MIME and .png filename
    const svgBytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const svgRes = validateBrandingImageBuffer({
      bytes: svgBytes,
      declaredMimeType: "image/png",
      originalFileName: "evil.png",
    });
    expect(svgRes.ok).toBe(false);
    if (!svgRes.ok) expect(svgRes.code).toBe("INVALID_FILE_SIGNATURE");

    // HTML / script payload
    const htmlRes = validateBrandingImageBuffer({
      bytes: new TextEncoder().encode("<!DOCTYPE html><script>alert(1)</script>"),
      declaredMimeType: "image/jpeg",
      originalFileName: "xss.jpg",
    });
    expect(htmlRes.ok).toBe(false);

    // PDF header rejected for branding bucket
    const pdfRes = validateBrandingImageBuffer({
      bytes: new TextEncoder().encode("%PDF-1.4\n1 0 obj"),
      declaredMimeType: "application/pdf",
      originalFileName: "doc.pdf",
    });
    expect(pdfRes.ok).toBe(false);

    // MIME mismatch: valid PNG bytes claiming to be image/webp
    const mismatchRes = validateBrandingImageBuffer({
      bytes: VALID_PNG_HEADER,
      declaredMimeType: "image/webp",
      originalFileName: "mismatch.webp",
    });
    expect(mismatchRes.ok).toBe(false);
    if (!mismatchRes.ok) expect(mismatchRes.code).toBe("MIME_MISMATCH");

    // image/jpg alias normalizes smoothly when actual bytes are JPEG
    const jpegAlias = validateBrandingImageBuffer({
      bytes: VALID_JPEG_HEADER,
      declaredMimeType: "image/jpg",
      originalFileName: "showroom photo (final).JPG",
    });
    expect(jpegAlias.ok).toBe(true);
    if (jpegAlias.ok) {
      expect(jpegAlias.data.mimeType).toBe("image/jpeg");
      expect(jpegAlias.data.extension).toBe("jpg");
      expect(jpegAlias.data.sanitizedFileName).toBe("showroom-photo-final.jpg");
    }
  });

  it("blocks filename traversal and restricts object paths strictly to tenant branding prefix", () => {
    const travRes = validateBrandingImageBuffer({
      bytes: VALID_PNG_HEADER,
      declaredMimeType: "image/png",
      originalFileName: "../../etc/passwd.png",
    });
    expect(travRes.ok).toBe(false);
    if (!travRes.ok) expect(travRes.code).toBe("INVALID_FILENAME");

    expect(sanitizeBrandingFileName("C:\\fakepath\\Logo 2026!!.PNG", "png")).toBe("Logo-2026.png");

    const shopA = "11111111-1111-4111-8111-111111111111";
    const shopB = "22222222-2222-4222-8222-222222222222";
    const validPath = buildShopBrandingObjectPath(shopA, "logo", "abcd1234efgh5678", "webp");
    expect(validPath).toBe(`shops/${shopA}/branding/logo-abcd1234efgh5678.webp`);

    expect(isOwnedShopBrandingObjectPath(shopA, validPath)).toBe(true);
    // Cross-shop target blocked
    expect(isOwnedShopBrandingObjectPath(shopB, validPath)).toBe(false);
    // KYC path or traversal blocked
    expect(isOwnedShopBrandingObjectPath(shopA, `shops/${shopA}/kyc/doc-abcd1234.pdf`)).toBe(false);
    expect(isOwnedShopBrandingObjectPath(shopA, `shops/${shopA}/branding/../secret.png`)).toBe(false);
    expect(isOwnedShopBrandingObjectPath(shopA, `shops/${shopA}/branding/other-12345678.png`)).toBe(false);
  });
});

