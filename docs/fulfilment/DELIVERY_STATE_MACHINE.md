# AURIVON — Fulfilment & Delivery State Machine
**Document Version:** 1.0.0  
**Scope:** Order Lifecycle & Shipment State Management  
**Marketplace Brand:** AURIVON  

---

## 1. Unified State Hierarchy

AURIVON unifies showroom collection (Shop & Collect) and courier home delivery (Shop & Deliver) under a deterministic, transactionally enforced state machine.

### Complete Order Status Enum
```
pending ──► confirmed ──► processing ──► ready_for_dispatch ──► dispatched ──► in_transit ──► out_for_delivery ──► delivered
   │           │               │                 │                                                          ▲
   │           │               ▼                 ▼                                                          │
   │           │          ready_for_pickup ──► collected                                                    │
   │           │               │                     (Shop & Collect)                                       │
   ▼           ▼               ▼                                                                            │
cancelled   cancelled      cancelled ────────────► return_initiated ──► returned_to_origin ───────────────────┘
```

---

## 2. Transition Rules Matrix

| Current State | Target State | Fulfilment Type | Trigger / Event | Authorized Actor | Pre-Conditions & Effects |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `pending` | `confirmed` | Both | Payment successful or verified manual confirmation | System / Admin / Seller | Inventory reservation active |
| `pending` | `cancelled` | Both | Payment timeout or customer abort | System / Customer | Inventory reservation released |
| `confirmed` | `processing` | Both | Jeweller accepts order and begins workshop/packaging preparation | Jeweller Staff / Admin | SLA dispatch clock starts |
| `confirmed` | `cancelled` | Both | Jeweller rejection or merchant cancellation | Jeweller Staff / Admin | Inventory released, refund queued |
| `processing` | `ready_for_pickup` | Shop & Collect | Packaging complete, held in showroom safe | Jeweller Staff | Collection passcode SMS/email sent to customer |
| `processing` | `ready_for_dispatch` | Home Delivery | Tamper-evident manifest generated, package sealed | Jeweller Staff | Shipment created with tracking number & AWB |
| `ready_for_pickup` | `collected` | Shop & Collect | Customer visits showroom, passcode verified | Jeweller Staff | Stock deducted from hand & reserved; complete |
| `ready_for_dispatch` | `dispatched` | Home Delivery | Handed over to courier driver or delivery fleet | Jeweller Staff / Courier Webhook | Courier pickup scanned |
| `dispatched` | `in_transit` | Home Delivery | Linehaul transit or sorting hub scan | Courier Webhook / Courier API | In transit milestone recorded |
| `in_transit` | `out_for_delivery` | Home Delivery | Delivery van out for delivery at destination hub | Courier Webhook / Courier API | Customer delivery OTP generated and dispatched |
| `out_for_delivery` | `delivery_attempt_failed`| Home Delivery | Customer unavailable, door locked, phone unreachable | Courier Webhook / Courier API | Reschedule delivery next working day |
| `delivery_attempt_failed`| `out_for_delivery`| Home Delivery | Next re-attempt dispatched | Courier Webhook / Courier API | Maximum 3 attempts before RTO |
| `out_for_delivery` | `delivered` | Home Delivery | Customer OTP verified at door | Courier Webhook / Jeweller Staff | Permanent stock deduction; order completed |
| `delivered` | `return_initiated` | Home Delivery | Customer requests defect/damage return | Customer / Admin | Must satisfy return policy window |
| `delivery_attempt_failed`| `returned_to_origin` | Home Delivery | Exhausted reattempts; package returned to shop | Courier Webhook / Jeweller Staff | Item restocked; inventory returned to hand |
| `return_initiated` | `returned_to_origin` | Home Delivery | Return shipment received back at showroom | Jeweller Staff | Workshop inspection; refund processed |

---

## 3. Actor Roles & Permissions

1. **Customer:**
   - May cancel orders only while in `pending` status.
   - May initiate returns on eligible `delivered` orders within the designated return inspection window.
   - Accesses real-time tracking events, courier milestones, and delivery passcodes exclusively for orders they own.
2. **Jeweller Showroom Staff (`owner`, `manager`, `staff`):**
   - Authorized to transition orders assigned to their `shop_id` from `confirmed` through to `ready_for_dispatch` and `dispatched`.
   - Generates shipment manifests and assigns AWB / tracking numbers.
   - Verifies delivery passcodes (or collection passcodes) to finalize handover.
   - Prohibited from accessing or modifying orders belonging to competitor showrooms.
3. **Platform Administrator (`super_admin`, `compliance_admin`, `ops_admin`):**
   - Holds global override authority across all showrooms.
   - May cancel, reassign, or force-resolve delivery disputes, tracking exceptions, and lost-in-transit claims with audited rationale.
4. **Courier Provider (Automated Webhook):**
   - Authenticated via provider-specific cryptographic signatures (HMAC-SHA256).
   - Ingests milestone updates (`dispatched`, `in_transit`, `out_for_delivery`, `delivery_attempt_failed`, `delivered`, `returned_to_origin`).

---

## 4. Exception Handling & Tamper Protection

1. **Delivery Attempt Failures:**
   - When a delivery fails (e.g. consignee not reachable), status moves to `delivery_attempt_failed`.
   - A `ShipmentEvent` is appended with failure reasons (e.g. `customer_unavailable`, `incorrect_address`, `entry_restricted`).
   - Customer receives automated notification to re-confirm address or arrange handover window.
2. **Delivery OTP Verification:**
   - Delivery completion strictly requires verifying the 6-digit cryptographic passcode (`delivery_passcode` on `shipments` table).
   - Once successfully verified, `status` advances to `delivered`, `delivered_at = now()`, and `is_passcode_verified = true`.
   - Verification locks against double-use or brute-force replay.
