import "server-only";
import { db } from "@/lib/db";
import { getServerEnv } from "@/lib/env.server";
import { KYC_DOCUMENT_TYPES, type KycDocumentType } from "./schemas";
import {
  DEFAULT_KYC_UPLOAD_POLICY,
  KYC_SUPPORTED_MIME_TYPES,
  type KycUploadPolicy,
  type SupportedKycMimeType,
} from "./kyc-policy";

/**
 * Loads the active KYC upload policy from `platform_settings['onboarding.kyc_policy']`
 * and merges validated optional environment overrides (`KYC_MAX_FILE_BYTES`,
 * `KYC_MAX_DOCUMENTS_PER_SHOP`), keeping Decisions 01, 13, and 23 configurable.
 */
export async function getKycUploadPolicy(): Promise<KycUploadPolicy> {
  const env = getServerEnv();
  const base: KycUploadPolicy = {
    ...DEFAULT_KYC_UPLOAD_POLICY,
    allowedMimeTypes: [...DEFAULT_KYC_UPLOAD_POLICY.allowedMimeTypes],
    mandatoryDocumentTypes: [...DEFAULT_KYC_UPLOAD_POLICY.mandatoryDocumentTypes],
  };

  try {
    const setting = await db.platformSetting.findUnique({
      where: { key: "onboarding.kyc_policy" },
      select: { value: true },
    });

    if (setting && typeof setting.value === "object" && setting.value !== null && !Array.isArray(setting.value)) {
      const raw = setting.value as Record<string, unknown>;

      if (typeof raw.maxFileSizeBytes === "number" && Number.isFinite(raw.maxFileSizeBytes) && raw.maxFileSizeBytes >= 1024) {
        base.maxFileSizeBytes = Math.min(Math.floor(raw.maxFileSizeBytes), 50 * 1024 * 1024);
      }

      if (typeof raw.maxDocumentsPerShop === "number" && Number.isFinite(raw.maxDocumentsPerShop) && raw.maxDocumentsPerShop >= 1) {
        base.maxDocumentsPerShop = Math.min(Math.floor(raw.maxDocumentsPerShop), 50);
      }

      if (Array.isArray(raw.allowedMimeTypes)) {
        const filtered = raw.allowedMimeTypes.filter((m): m is SupportedKycMimeType =>
          typeof m === "string" && (KYC_SUPPORTED_MIME_TYPES as readonly string[]).includes(m)
        );
        if (filtered.length > 0) {
          base.allowedMimeTypes = filtered;
        }
      }

      if (Array.isArray(raw.mandatoryDocumentTypes)) {
        base.mandatoryDocumentTypes = raw.mandatoryDocumentTypes.filter((d): d is KycDocumentType =>
          typeof d === "string" && (KYC_DOCUMENT_TYPES as readonly string[]).includes(d)
        );
      }

      if (typeof raw.requireAdminVerificationForActivation === "boolean") {
        base.requireAdminVerificationForActivation = raw.requireAdminVerificationForActivation;
      }

      if (typeof raw.policyStatus === "string" && raw.policyStatus.trim()) {
        base.policyStatus = raw.policyStatus.trim();
      }
    }
  } catch {
    // Fall back safely to conservative default policy if settings lookup fails cleanly
  }

  if (env.KYC_MAX_FILE_BYTES) {
    const parsed = Number(env.KYC_MAX_FILE_BYTES);
    if (Number.isFinite(parsed) && parsed >= 1024) {
      base.maxFileSizeBytes = Math.min(parsed, 50 * 1024 * 1024);
    }
  }

  if (env.KYC_MAX_DOCUMENTS_PER_SHOP) {
    const parsed = Number(env.KYC_MAX_DOCUMENTS_PER_SHOP);
    if (Number.isFinite(parsed) && parsed >= 1) {
      base.maxDocumentsPerShop = Math.min(parsed, 50);
    }
  }

  return base;
}

