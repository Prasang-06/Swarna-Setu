# AURIVON — Unresolved Founder Fulfilment & Commercial Decisions
**Document Version:** 1.0.0  
**Scope:** Commercial, Legal, Insurance, and Operational Decision Ledger  
**Marketplace Brand:** AURIVON  

---

## Executive Overview

Module 09B establishes a robust, extensible technical foundation for Home Delivery & Fulfilment (Shop & Deliver). However, in accordance with the strict non-fabrication rule of AURIVON engineering, commercial, legal, and operational policies cannot be invented by AI assistants or software engineers.

The following **12 commercial decisions** require formal review, legal validation, and commercial sign-off by the platform founder prior to commercial launch.

---

### Decision 01: Commercial Courier Partner Selection & Master Agreements
- **Context:** High-value fine jewellery and bullion transport cannot use standard parcel networks due to theft risk and carrier value caps.
- **Decision Required:** Which specialized security logistics providers will AURIVON contract with as official platform carriers?
  - Options: *Sequel Logistics (Sequel Secure)*, *BVC Logistics*, *Blue Dart Apex (Secured)*, *Delhivery Secured*, or a hybrid routing model based on consignment valuation.
- **Engineering Status:** `CourierAdapter` interface implemented. Ready for SDK injection once partner contracts and API credentials are provided.

### Decision 02: Shipping Fee Ownership & Absorption Model
- **Context:** Shipping insured jewellery incurs substantial freight and transit insurance fees (typically ₹250–₹1,500+ per shipment).
- **Decision Required:** Who bears the shipping charge?
  - Model A: *Customer pays full calculated freight* at checkout.
  - Model B: *Jeweller showroom absorbs freight* (configured via `shop_delivery_settings.free_shipping_threshold`).
  - Model C: *AURIVON platform subsidises shipping* as a marketplace promotion or subscription tier benefit.
- **Engineering Status:** Engine supports all three models via `shop_delivery_settings`. Defaults to jeweller-configured rates and blocks checkout if unconfigured.

### Decision 03: Transit Insurance Coverage & Premium Liability
- **Context:** Precious metals and diamond jewellery consignments require 100% all-risk transit insurance against armed robbery, loss, pilferage, and vehicular accidents.
- **Decision Required:** Will transit insurance be provided under AURIVON's master policy, under the individual jeweller's open marine cargo policy, or bundled directly through the security carrier (e.g., Sequel's declared value insurance)?
- **Engineering Status:** Shipment data model includes `insurance_provider`, `insurance_policy_number`, and `declared_value`.

### Decision 04: Lost-in-Transit & Damaged Goods Liability Allocation
- **Context:** In the rare event of consignment tampering, loss, or transit damage before OTP verification.
- **Decision Required:** Legal apportionment of financial loss between the platform, seller, courier, and insurer during the claims adjudication period. Does the customer receive an immediate refund from platform reserve funds, or only after the insurance claim settles?
- **Engineering Status:** Admin dispute override action (`adminResolveDeliveryDisputeAction`) implemented for platform compliance operations.

### Decision 05: Secure Packaging & Tamper-Evident Seal Standards
- **Context:** Handover integrity requires strict physical packaging protocols.
- **Decision Required:** Mandate for standardized AURIVON-branded tamper-evident security bags (with serialised VOID tape and dual-scan barcodes) that jewellers must use for all platform shipments.
- **Engineering Status:** Placeholder for tamper bag serial numbers (`tamperSealNumber`) included in shipment manifest schema.

### Decision 06: Maximum Value Ceiling per Delivery Consignment
- **Context:** RBI regulations, cash limits, and courier insurance tiers place strict upper bounds on parcel valuation.
- **Decision Required:** What is the maximum order value permitted for home delivery? (e.g., ₹200,000 / ₹500,000 / ₹1,000,000). Orders exceeding this ceiling must be forced to showroom collection (Shop & Collect).
- **Engineering Status:** Supported via `shops.delivery_max_order_value` column.

### Decision 07: Customer Identity Verification at Delivery Handover
- **Context:** Fine jewellery delivery requires stringent proof of delivery to protect against fraudulent claims.
- **Decision Required:** Is the 6-digit cryptographic OTP sufficient for handover, or must the delivery agent photograph the consignee's government photo ID (Aadhaar / PAN card / Passport) for high-value consignments?
- **Engineering Status:** 6-digit delivery OTP verification is fully operational. Geofenced verification and ID photo capture slots are prepared in `shipments.delivery_proof`.

### Decision 08: Customer Return & Refund Authorization Policy
- **Context:** E-commerce consumer protection laws require clear return guidelines, but jewellery carries re-stocking, melting, testing, and tampering risks.
- **Decision Required:** What is AURIVON's official return policy for home delivery orders?
  - Are returns allowed for change of mind or strictly for transit damage and manufacturing defects?
  - Who pays for insured reverse logistics?
  - Is an administrative authorization or jeweller video inspection required prior to return approval?
- **Engineering Status:** State machine implements `return_initiated` ➔ `returned_to_origin` with full RBAC access controls.

### Decision 09: Return Window Duration & Bullion Exclusion
- **Context:** Bullion coins and bars fluctuate constantly with daily spot market prices and cannot be returned under ordinary e-commerce return terms.
- **Decision Required:** Formalize return window (e.g., 48 hours from delivery timestamp) and confirm that bullion and custom-crafted jewellery are strictly non-returnable.
- **Engineering Status:** Timeframe logic parameterizable in platform configuration.

### Decision 10: Failed Delivery Re-attempt Limit & RTO Triggers
- **Context:** Couriers make multiple delivery attempts if consignees are unavailable.
- **Decision Required:** Maximum number of delivery attempts (e.g., 3 attempts across 3 consecutive business days) before a shipment is automatically returned to the jeweller (Return to Origin — RTO), and whether the customer is charged an RTO fee.
- **Engineering Status:** State machine supports re-attempts (`out_for_delivery` ➔ `delivery_attempt_failed` ➔ `out_for_delivery`) and final transition to `returned_to_origin`.

### Decision 11: Inter-State E-Way Bill & GST Compliance
- **Context:** Shipments exceeding ₹50,000 moving across state lines in India require an electronic E-Way Bill generated on the GST portal.
- **Decision Required:** Is the individual jeweller exclusively responsible for generating and attaching the GST E-Way Bill to the shipping manifest, or will AURIVON provide an automated E-Way Bill generation integration via a GST Suvidha Provider (GSP)?
- **Engineering Status:** Shipment manifest data model stores `ewayBillNumber`.

### Decision 12: Remote Area Serviceability & Surcharges
- **Context:** Certain remote PIN codes incur significant courier surcharge premiums or are outside insured security courier zones.
- **Decision Required:** Will AURIVON restrict home delivery strictly to Tier 1 and Tier 2 metro PIN codes where armored transport is active, or allow national delivery with passed-through surcharge fees?
- **Engineering Status:** Showrooms can whitelist exact serviceable PIN codes in `shop_delivery_settings.serviceable_pincodes`.
