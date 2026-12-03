# AURIVON — Courier Integration & Webhook Architecture
**Document Version:** 1.0.0  
**Scope:** Courier Adapters, Manual Dispatch, and Webhook Ingestion  
**Marketplace Brand:** AURIVON  

---

## 1. Architecture Overview

AURIVON decouples marketplace fulfilment workflows from specific logistics vendors via an extensible provider interface (`CourierAdapter`). This guarantees that adding commercial 3PL carriers (such as Blue Dart Apex, Delhivery Secured, Sequel Logistics, or BVC Logistics) requires zero changes to core order management, shopping carts, or accounting engines.

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                              AURIVON Platform                               │
│                                                                             │
│   ┌────────────────────┐    ┌────────────────────┐    ┌─────────────────┐   │
│   │   Order Checkout   │    │  Seller Workspace  │    │ Customer Orders │   │
│   └─────────┬──────────┘    └─────────┬──────────┘    └────────┬────────┘   │
│             │                         │                        │            │
│             └────────────────┬────────┴────────────────────────┘            │
│                              ▼                                              │
│                    ┌─────────────────────┐                                  │
│                    │   ShipmentService   │                                  │
│                    └─────────┬───────────┘                                  │
│                              ▼                                              │
│                    ┌─────────────────────┐                                  │
│                    │   CourierRegistry   │                                  │
│                    └─────────┬───────────┘                                  │
└──────────────────────────────┼──────────────────────────────────────────────┘
                               │
            ┌──────────────────┼──────────────────┐
            ▼                  ▼                  ▼
┌───────────────────────┐ ┌─────────┐ ┌───────────────────────┐
│     ManualAdapter     │ │  Mock   │ │   Commercial 3PL      │
│ (Custom / Showroom    │ │ Adapter │ │ (Blue Dart / Sequel / │
│  Fleet Dispatch)      │ │  (Dev)  │ │  Delhivery / BVC)     │
└───────────────────────┘ └─────────┘ └───────────────────────┘
```

---

## 2. CourierAdapter Specification

Every adapter implements the `CourierAdapter` interface:

```typescript
export interface CourierAdapter {
  readonly providerCode: CourierProviderCode;
  readonly providerName: string;

  /**
   * Generates a shipping consignment manifest, allocating tracking number and AWB.
   */
  createConsignment(request: CreateConsignmentRequest): Promise<CreateConsignmentResponse>;

  /**
   * Fetches real-time milestone events from the carrier API.
   */
  trackShipment(trackingNumber: string): Promise<TrackingMilestone[]>;

  /**
   * Cancels a generated consignment prior to dispatch handover.
   */
  cancelConsignment(trackingNumber: string): Promise<{ success: boolean; message?: string }>;

  /**
   * Verifies an inbound webhook HTTP request from the carrier.
   */
  verifyWebhook(payload: string, headers: Record<string, string>): Promise<boolean>;

  /**
   * Parses verified webhook body into normalized AURIVON shipment events.
   */
  parseWebhookPayload(payload: unknown): WebhookEventPayload;
}
```

---

## 3. Implemented Adapters

### A. Authorized Manual Dispatch Adapter (`ManualCourierAdapter`)
- **Use Case:** For jewellers utilizing their own trusted courier relationship, bonded showroom couriers, or local armed escorts.
- **Workflow:**
  1. Showroom staff manually inputs the carrier name (e.g. "Sequel Logistics"), Airway Bill (AWB) number, and external tracking URL.
  2. The system generates an internal consignment reference (`AUR-SHP-...`) and 6-digit delivery passcode.
  3. Status updates and physical delivery confirmation are executed directly in the jeweller portal upon receipt of delivery paperwork or customer passcode.

### B. Mock Courier Adapter (`MockCourierAdapter`)
- **Use Case:** Local engineering, staging environments, and end-to-end integration tests.
- **Features:**
  - Simulates dynamic consignment generation with realistic tracking codes (`MOCK-TRK-...`).
  - Verifies HMAC-SHA256 signatures generated with shared secret `MOCK_COURIER_WEBHOOK_SECRET`.
  - Replays realistic milestone sequences (`dispatched` ➔ `in_transit` ➔ `out_for_delivery` ➔ `delivered`).

---

## 4. Webhook Security Contract & Replay Protection

### A. Endpoint Specification
- **Path:** `/api/fulfilment/webhook/[provider]`
- **Method:** `POST`
- **Supported Providers:** `mock_courier`, `bluedart`, `sequel`, `delhivery`

### B. Cryptographic Verification
1. Inbound requests must supply the HMAC-SHA256 signature header (`x-courier-signature` or provider equivalent).
2. The endpoint reads the raw request body as binary/text.
3. The adapter computes the HMAC digest of the raw body using the provider's pre-shared secret key.
4. Timestamps older than 5 minutes are rejected to prevent replay attacks.
5. In case of signature mismatch, the endpoint immediately aborts with `HTTP 401 Unauthorized` and logs an audited security incident.

### C. Replay Protection & Deduplication
To guarantee that duplicate webhook deliveries do not corrupt the order lifecycle or trigger duplicate customer notifications:
1. Each event is recorded in the `shipment_events` table.
2. The table enforces a composite unique constraint:
   ```sql
   CONSTRAINT uq_shipment_events_dedup UNIQUE (shipment_id, event_code, occurred_at);
   ```
3. If an identical webhook payload is retransmitted, the ingestion engine detects the unique key violation, gracefully ignores the duplicate, and returns `HTTP 200 OK` (acknowledging receipt without duplicate state mutations).

---

## 5. Commercial 3PL Production Roadmap

Prior to enabling commercial carriers in production, the platform founder must configure:
1. **Blue Dart Apex (Jewellery Express):** Specialized secure valuables service. Requires contract number, customer code, and Blue Dart API key.
2. **Sequel Logistics (Sequel Secure):** Armored logistics and tamper-evident high-value transport for fine jewellery and bullion. Requires Sequel Secure API integration and insured liability riders.
3. **Delhivery Secured:** Barcode-tracked high-value parcels with integrated geofenced OTP delivery confirmation.
