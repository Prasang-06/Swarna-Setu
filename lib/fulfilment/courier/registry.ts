// =============================================================================
// AURIVON — MODULE 09B: COURIER ADAPTER REGISTRY
// =============================================================================

import "server-only";
import type { CourierAdapter } from "../types";
import { ManualDispatchAdapter } from "./manual-adapter";
import { MockCourierAdapter } from "./mock-adapter";
import {
  isMockCourierEnvironmentAllowed,
  isPartnerConfiguredInEnvironment,
} from "../partners";
import { ValidationError } from "@/lib/errors/app-error";

const manualAdapter = new ManualDispatchAdapter();
const mockAdapter = new MockCourierAdapter();

const ADAPTER_REGISTRY: Record<string, CourierAdapter> = {
  manual_dispatch: manualAdapter,
  mock_courier: mockAdapter,
};

export function getCourierAdapter(providerId: string): CourierAdapter {
  const normalized = providerId.toLowerCase().trim();

  if (normalized === "mock_courier" && !isMockCourierEnvironmentAllowed()) {
    throw new ValidationError(
      "Mock courier dispatch is disabled in production. Configure an approved third-party or manual dispatch partner."
    );
  }

  const adapter = ADAPTER_REGISTRY[normalized];

  if (!adapter) {
    if (
      ["shadowfax_hyperlocal", "borzo_local", "porter_local", "delhivery_express", "shiprocket_agg"].includes(
        normalized
      )
    ) {
      const configured = isPartnerConfiguredInEnvironment(normalized);
      throw new ValidationError(
        configured
          ? `Partner '${providerId}' credentials are detected, but automated API transport adapter is not yet activated.`
          : `Third-party partner '${providerId}' requires valid environment API credentials before creating live bookings.`
      );
    }

    throw new ValidationError(
      `Unsupported or unapproved courier provider: '${providerId}'. AURIVON supports authorized manual dispatch and approved secure courier integrations.`
    );
  }

  return adapter;
}

export function getAllSupportedCourierProviders(): Array<{ id: string; name: string }> {
  return Object.values(ADAPTER_REGISTRY).map((adapter) => ({
    id: adapter.providerId,
    name: adapter.displayName,
  }));
}
