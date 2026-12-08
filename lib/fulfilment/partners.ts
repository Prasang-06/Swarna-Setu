// =============================================================================
// AURIVON — MODULE 15: THIRD-PARTY HYPERLOCAL & COURIER PARTNER REGISTRY
// Environment-safe: Mock adapters restricted to dev/test; external partners fail
// closed until real credentials are configured in server environment variables.
// =============================================================================

import "server-only";
import type { ThirdPartyPartnerStatusDTO } from "./types";

interface PartnerBlueprint {
  providerId: string;
  displayName: string;
  mode: ThirdPartyPartnerStatusDTO["mode"];
  supportsSameDay: boolean;
  requiredEnvKeys: string[];
  description: string;
}

const PARTNER_CATALOG: PartnerBlueprint[] = [
  {
    providerId: "manual_dispatch",
    displayName: "Showroom Managed / Local Rider Dispatch",
    mode: "showroom_manual",
    supportsSameDay: true,
    requiredEnvKeys: [],
    description:
      "Showroom assigns an authorized runner or local courier manually and updates AWB/tracking inside Seller Portal.",
  },
  {
    providerId: "mock_courier",
    displayName: "AURIVON Sandbox Express (Testing Only)",
    mode: "test_mock",
    supportsSameDay: true,
    requiredEnvKeys: [],
    description:
      "Deterministic mock courier adapter restricted to local development and automated Vitest suites.",
  },
  {
    providerId: "shadowfax_hyperlocal",
    displayName: "Shadowfax Hyperlocal Same-Day",
    mode: "hyperlocal_same_day",
    supportsSameDay: true,
    requiredEnvKeys: ["SHADOWFAX_API_KEY", "SHADOWFAX_WEBHOOK_SECRET"],
    description:
      "Third-party intra-city hyperlocal rider dispatch for Nagpur & city zones (requires production API credentials).",
  },
  {
    providerId: "borzo_local",
    displayName: "Borzo Same-Day Local Courier",
    mode: "hyperlocal_same_day",
    supportsSameDay: true,
    requiredEnvKeys: ["BORZO_API_TOKEN", "BORZO_WEBHOOK_SECRET"],
    description:
      "Third-party point-to-point intra-city courier for fashion jewellery parcels (requires production API token).",
  },
  {
    providerId: "porter_local",
    displayName: "Porter Two-Wheeler Hyperlocal",
    mode: "hyperlocal_same_day",
    supportsSameDay: true,
    requiredEnvKeys: ["PORTER_API_KEY", "PORTER_WEBHOOK_SECRET"],
    description:
      "Instant two-wheeler pickup and customer delivery integration (requires production API credentials).",
  },
  {
    providerId: "delhivery_express",
    displayName: "Delhivery Surface & Air Express",
    mode: "national_courier",
    supportsSameDay: false,
    requiredEnvKeys: ["DELHIVERY_API_TOKEN", "DELHIVERY_WEBHOOK_SECRET"],
    description:
      "Standard multi-city parcel courier integration (requires Delhivery client token).",
  },
  {
    providerId: "shiprocket_agg",
    displayName: "Shiprocket Multi-Carrier Aggregator",
    mode: "national_courier",
    supportsSameDay: false,
    requiredEnvKeys: ["SHIPROCKET_EMAIL", "SHIPROCKET_PASSWORD", "SHIPROCKET_WEBHOOK_SECRET"],
    description:
      "Multi-courier standard shipping aggregator (requires Shiprocket API account).",
  },
];

export function isMockCourierEnvironmentAllowed(): boolean {
  if (process.env.ALLOW_MOCK_COURIER === "true") return true;
  if (process.env.NODE_ENV === "test") return true;
  return process.env.NODE_ENV !== "production";
}

export function isPartnerConfiguredInEnvironment(providerId: string): boolean {
  const norm = providerId.trim().toLowerCase();
  if (norm === "manual_dispatch") return true;
  if (norm === "mock_courier") return isMockCourierEnvironmentAllowed();

  const blueprint = PARTNER_CATALOG.find((p) => p.providerId === norm);
  if (!blueprint) return false;
  if (blueprint.requiredEnvKeys.length === 0) return true;
  return blueprint.requiredEnvKeys.every((key) => {
    const val = process.env[key];
    return typeof val === "string" && val.trim().length > 0;
  });
}

export function listThirdPartyPartnerStatuses(): ThirdPartyPartnerStatusDTO[] {
  const allowMock = isMockCourierEnvironmentAllowed();
  return PARTNER_CATALOG.map((p) => {
    const isEnvironmentAllowed = p.providerId === "mock_courier" ? allowMock : true;
    const isConfigured = isPartnerConfiguredInEnvironment(p.providerId);

    let statusNote = p.description;
    if (p.providerId === "mock_courier" && !allowMock) {
      statusNote = "Disabled in production environment (ALLOW_MOCK_COURIER not set).";
    } else if (p.requiredEnvKeys.length > 0 && !isConfigured) {
      statusNote = `Awaiting credentials (${p.requiredEnvKeys.join(", ")}) — booking stays fail-closed until configured.`;
    } else if (isConfigured && p.providerId !== "manual_dispatch" && p.providerId !== "mock_courier") {
      statusNote = "Credentials detected in environment.";
    }

    return {
      providerId: p.providerId,
      displayName: p.displayName,
      mode: p.mode,
      isEnvironmentAllowed,
      isConfigured,
      supportsSameDay: p.supportsSameDay,
      requiredEnvKeys: p.requiredEnvKeys,
      statusNote,
    };
  });
}
