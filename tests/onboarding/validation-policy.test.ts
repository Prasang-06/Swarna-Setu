import { describe, it, expect } from "vitest";
import {
  registerSellerInputSchema,
  shopOnboardingDraftSchema,
  shopOnboardingSubmitSchema,
  kycDocumentMetadataSchema,
  mapZodIssuesToFieldIssues,
} from "@/lib/onboarding/schemas";
import {
  DEFAULT_KYC_UPLOAD_POLICY,
  maskComplianceIdentifier,
  sanitizeKycFileName,
  validateKycFileBuffer,
} from "@/lib/onboarding/kyc-policy";
import { classifyRoute } from "@/middleware";

const VALID_PDF_BUFFER = Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF", "utf8");

const VALID_PNG_BUFFER = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

const VALID_JPEG_BUFFER = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);

const VALID_WEBP_BUFFER = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]);

describe("Module 04A — Onboarding Schemas, Policy Neutrality & KYC File Validation", () => {
  describe("1. GSTIN, PAN, BIS & Address Schema Validation", () => {
    it("normalizes uppercase and accepts valid Indian GSTIN, PAN, BIS hallmark, and PIN code", () => {
      const parsed = shopOnboardingDraftSchema.safeParse({
        currentStep: 2,
        tradeDisplayName: "Mahal Heritage Ornaments",
        gstin: " 27aabcu9603r1zm ",
        pan: " aabcu9603r ",
        bisHallmarkLicense: " bis-ngp/2026-09 ",
        bisHallmarkValidUntil: "2028-12-31",
        registeredAddressLine1: "Plot 14, West High Court Road",
        locality: "Dharampeth",
        city: "Nagpur",
        state: "Maharashtra",
        pincode: "440010",
        contactPhone: "+91 98220 11223",
        contactEmail: "Compliance@MahalHeritage.example.com",
      });

      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.gstin).toBe("27AABCU9603R1ZM");
        expect(parsed.data.pan).toBe("AABCU9603R");
        expect(parsed.data.bisHallmarkLicense).toBe("BIS-NGP/2026-09");
        expect(parsed.data.contactEmail).toBe("compliance@mahalheritage.example.com");
      }
    });

    it("rejects malformed GSTIN, PAN, PIN code, and non-HTTP website URL with clear field issues", () => {
      const parsed = shopOnboardingDraftSchema.safeParse({
        gstin: "INVALID-GST",
        pan: "12345",
        pincode: "0123",
        websiteUrl: "javascript:alert(1)",
        bisHallmarkValidUntil: "2026/01/01",
      });

      expect(parsed.success).toBe(false);
      if (!parsed.success) {
        const issues = mapZodIssuesToFieldIssues(parsed.error);
        const fields = issues.map((i) => i.field);
        expect(fields).toContain("gstin");
        expect(fields).toContain("pan");
        expect(fields).toContain("pincode");
        expect(fields).toContain("websiteUrl");
        expect(fields).toContain("bisHallmarkValidUntil");
      }
    });

    it("remains policy-neutral: submission succeeds WITHOUT optional GSTIN, PAN, or BIS fields", () => {
      const parsed = shopOnboardingSubmitSchema.safeParse({
        tradeDisplayName: "Itwari Goldsmith Guild",
        contactPersonName: "Suresh Deshmukh",
        contactEmail: "guild@itwari.example.com",
        contactPhone: "+919823012345",
        locality: "Itwari",
        registeredAddressLine1: "Lane 3, Sarafa Bazaar",
        city: "Nagpur",
        state: "Maharashtra",
        pincode: "440002",
        gstin: "",
        pan: "",
        bisHallmarkLicense: "",
        declarationAccepted: true,
      });

      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.gstin).toBeNull();
        expect(parsed.data.pan).toBeNull();
        expect(parsed.data.bisHallmarkLicense).toBeNull();
      }
    });

    it("blocks final submission when declaration checkbox is unchecked or required address fields are missing", () => {
      const parsed = shopOnboardingSubmitSchema.safeParse({
        tradeDisplayName: "Itwari Goldsmith Guild",
        contactPersonName: "Suresh Deshmukh",
        contactEmail: "guild@itwari.example.com",
        contactPhone: "+919823012345",
        locality: "Itwari",
        city: "Nagpur",
        state: "Maharashtra",
        declarationAccepted: false,
      });

      expect(parsed.success).toBe(false);
      if (!parsed.success) {
        const fields = mapZodIssuesToFieldIssues(parsed.error).map((i) => i.field);
        expect(fields).toContain("registeredAddressLine1");
        expect(fields).toContain("pincode");
        expect(fields).toContain("declarationAccepted");
      }
    });

    it("validates registerSellerInputSchema with backward compatibility and draft toggle", () => {
      const parsed = registerSellerInputSchema.safeParse({
        ownerName: "Vikram",
        email: "vikram@example.com",
        phone: "+919822001122",
        shopName: "Vikram Ornaments",
        locality: "Mahal, Nagpur",
        password: "Password123!",
        submitImmediately: false,
      });

      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.submitImmediately).toBe(false);
      }
    });

    it("validates KYC document metadata enum strictly", () => {
      expect(
        kycDocumentMetadataSchema.safeParse({ documentType: "gst_certificate", documentTitle: "GST" })
          .success
      ).toBe(true);
      expect(kycDocumentMetadataSchema.safeParse({ documentType: "fake_type" }).success).toBe(false);
    });
  });

  describe("2. Magic-Byte Verification, Filename Sanitization & Masking", () => {
    it("accepts authentic PDF, PNG, JPEG, and WebP buffers with deterministic SHA-256", () => {
      const pdfRes = validateKycFileBuffer({
        buffer: VALID_PDF_BUFFER,
        declaredMimeType: "application/pdf",
        originalFileName: "GST Certificate (FY26).pdf",
      });
      expect(pdfRes.ok).toBe(true);
      if (pdfRes.ok) {
        expect(pdfRes.data.mimeType).toBe("application/pdf");
        expect(pdfRes.data.extension).toBe("pdf");
        expect(pdfRes.data.sanitizedFileName).toBe("GST-Certificate-FY26.pdf");
        expect(pdfRes.data.sha256Checksum).toHaveLength(64);
      }

      expect(
        validateKycFileBuffer({
          buffer: VALID_PNG_BUFFER,
          declaredMimeType: "image/png",
          originalFileName: "pan.png",
        }).ok
      ).toBe(true);

      expect(
        validateKycFileBuffer({
          buffer: VALID_JPEG_BUFFER,
          declaredMimeType: "image/jpeg",
          originalFileName: "hallmark.jpg",
        }).ok
      ).toBe(true);

      expect(
        validateKycFileBuffer({
          buffer: VALID_WEBP_BUFFER,
          declaredMimeType: "image/webp",
          originalFileName: "shop-front.webp",
        }).ok
      ).toBe(true);
    });

    it("rejects spoofed files claiming to be PDF or JPEG, empty files, oversized files, and traversal names", () => {
      const spoofedPdf = validateKycFileBuffer({
        buffer: Buffer.from("<html><script>alert(1)</script></html>", "utf8"),
        declaredMimeType: "application/pdf",
        originalFileName: "malicious.pdf",
      });
      expect(spoofedPdf.ok).toBe(false);

      const mimeMismatch = validateKycFileBuffer({
        buffer: VALID_PNG_BUFFER,
        declaredMimeType: "application/pdf",
        originalFileName: "renamed.pdf",
      });
      expect(mimeMismatch.ok).toBe(false);

      const emptyFile = validateKycFileBuffer({
        buffer: Buffer.alloc(0),
        declaredMimeType: "application/pdf",
        originalFileName: "empty.pdf",
      });
      expect(emptyFile.ok).toBe(false);

      const oversized = validateKycFileBuffer({
        buffer: VALID_PDF_BUFFER,
        declaredMimeType: "application/pdf",
        originalFileName: "big.pdf",
        policy: { ...DEFAULT_KYC_UPLOAD_POLICY, maxFileSizeBytes: 12 },
      });
      expect(oversized.ok).toBe(false);
      if (!oversized.ok) {
        expect(oversized.code).toBe("FILE_TOO_LARGE");
      }

      const traversal = validateKycFileBuffer({
        buffer: VALID_PDF_BUFFER,
        declaredMimeType: "application/pdf",
        originalFileName: "../../secrets.pdf",
      });
      expect(traversal.ok).toBe(false);
      if (!traversal.ok) {
        expect(traversal.code).toBe("INVALID_FILENAME");
      }
    });

    it("sanitizes arbitrary file names and masks regulatory identifiers safely", () => {
      expect(sanitizeKycFileName("C:\\fakepath\\pan card#1.jpg", "jpg")).toBe("pan-card-1.jpg");
      expect(maskComplianceIdentifier("27AABCU9603R1ZM")).toBe("27A**********ZM");
      expect(maskComplianceIdentifier("AABCU9603R")).toBe("AAB*****3R");
      expect(maskComplianceIdentifier("")).toBeNull();
    });

    it("protects /seller/onboarding route inside seller_protected boundary", () => {
      expect(classifyRoute("/seller/onboarding")).toBe("seller_protected");
      expect(classifyRoute("/seller/register")).toBe("auth_entry");
    });
  });
});
