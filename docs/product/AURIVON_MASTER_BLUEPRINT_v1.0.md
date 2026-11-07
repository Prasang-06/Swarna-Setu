# AURIVON — MASTER BLUEPRINT v1.0
**Project:** AURIVON (formerly SwarnaSetu)  
**Version:** 1.0  
**Status:** Approved Master Baseline Document  
**Date:** 2026-11-07  
**Approved By:** Product Owner  
**Repository Path:** `docs/product/AURIVON_MASTER_BLUEPRINT_v1.0.md`  
**Related Architecture Folder:** `03-architecture/`  

---

## 1. Executive Summary & Product Vision

### 1.1 The Vision
**AURIVON** is an authoritative, website-first, multi-vendor fine and fashion jewellery marketplace tailored specifically for independent Indian jewellery retailers and modern consumers. The platform preserves the high-trust relationship of traditional jewellery retail while providing digital discovery, transparent pricing, customized quotation workflows, and in-store collection fulfillment.

- **Brand Name:** AURIVON (Transitioned from initial project codename *SwarnaSetu*)
- **Brand Tagline:** *"Jewellery, made closer."*
- **Launch Market:** Nagpur and the Vidarbha regional jewellery cluster (Maharashtra, India), designed for progressive expansion to tier-2 and tier-1 Indian jewellery hubs.
- **Core Value Proposition:**
  - **For Customers:** Discover authentic local jewellery houses, browse hallmarked gold, diamond, and fashion jewellery, compare live purity and making charges, request bespoke design quotations, and reserve pieces for secure in-store physical inspection.
  - **For Jewellers:** Professional digital storefront, multi-staff access control, digital catalogue management, bespoke enquiry handling, live quotation builder with gold-rate snapshots, and local customer acquisition without the prohibitive fees of national aggregator monopolies.
  - **For Platform Governance:** Comprehensive tenant isolation, verification workflows for hallmarked jewelers, emergency maintenance controls, and an immutable, append-only administrative audit trail.

---

## 2. Business Model & Commercial Direction

### 2.1 Marketplace Operating Model
- **Primary Operational Model:** Marketplace Facilitator with In-Store Physical Collection.
- **Seller of Record (Decision 01):** Independent jeweller shops remain the direct sellers of record for jewellery pieces. Jewellers issue the official tax invoice and purity certificates directly to the customer at the time of in-store collection.
- **Order Fulfilment Model:** In-store collection at the jeweller's verified showroom/branch. Customers inspect the piece physically, verify purity (via in-store Karatmeter or BIS hallmark inspection), and confirm collection. Home delivery is deferred from launch.

### 2.2 Commercial & Monetisation Structure
1. **Jeweller Shop Subscription:**
   - **Pilot / Introductory Fee:** ₹500 for the first month.
   - **Standard Monthly Retainer:** ₹1,500/month per active shop.
   - **Grace Period:** 7-day operational grace period upon billing renewal before shop catalogue visibility transitions to paused status.
2. **Deposit & Settlement Handling:**
   - **Launch Model:** In-store settlement and manual settlement records.
   - **Online Payment Gateway Integration:** Deferred from the immediate launch scope. Online payment provider credentials, payment webhooks, and automated refund processors remain strictly deferred until formal commercial selection and legal review.

---

## 3. The Three Integrated Portals

AURIVON is architected around three dedicated, role-segregated portals sharing a single modular application core:

```
┌────────────────────────────────────────────────────────────────────────┐
│                        AURIVON PLATFORM                                │
├───────────────────┬────────────────────────────┬───────────────────────┤
│  CUSTOMER PORTAL  │      JEWELLER PORTAL       │     ADMIN PORTAL      │
│  (Storefront)     │   (Shop Operations Hub)    │   (Platform Console)  │
├───────────────────┼────────────────────────────┼───────────────────────┤
│ • Public Browsing │ • Shop Profile & Branches  │ • Shop Onboarding     │
│ • Jewellery Search│ • Multi-Staff RBAC         │ • Purity Verification │
│ • Product Compare │ • Catalogue & Variants     │ • Catalogue Mod.      │
│ • Bespoke Enquiries│ • Live Quotation Builder  │ • Audit Oversight     │
│ • Quote Review    │ • In-Store Collection Ops  │ • Emergency Controls  │
│ • Customer Account│ • Shop-Level Analytics     │ • Maintenance Switches│
└───────────────────┴────────────────────────────┴───────────────────────┘
```

### 3.1 Customer Portal (Public Storefront & Private Account)
- **Public Browsing (Zero Login Required):** Complete guest accessibility to search, view shop showcases, inspect product details, apply purity/weight filters, and view pricing breakdowns.
- **Private Account Area (Auth Required):** Access to active bookings, custom design quotations, wishlist items, and personal notification preferences.

### 3.2 Jeweller Portal (Shop Operations Hub)
- **Multi-Tenant Shop Partitioning:** Every operational resource (catalogues, quotations, orders, staff) is strictly scoped to the jeweller's `shop_id`.
- **Role-Based Staff Access:** Granular roles (`owner`, `manager`, `staff`) with explicit permission overrides (`catalogue.create`, `orders.update_status`, `quotations.manage`, `staff.manage`).
- **Showroom Branch Support:** Ability to define multiple showroom locations with assigned primary collection counters.

### 3.3 Admin Portal (Platform Operations & Governance)
- **Verification Authority:** Dedicated workflow to inspect jeweller KYC, GSTIN, BIS hallmark registration, and physical premises proof.
- **Catalogue Moderation:** Oversight and approval of published jewellery listings and taxonomy categories.
- **System Safety Switches:** Per-portal maintenance mode toggles (`customer`, `jeweller`, `admin`) to pause traffic during maintenance or critical bullion market events.
- **Append-Only Audit Log:** Centralized inspection of all administrative interventions with captured reason, actor ID, request IP, and before/after diffs.

---

## 4. End-to-End User Journeys

### 4.1 Customer Discovery to In-Store Collection Journey
```mermaid
sequenceDiagram
    autonumber
    actor C as Customer
    participant M as Storefront
    participant S as Jeweller Shop
    participant P as Showroom Counter

    C->>M: Browse Jewellery & Select Item
    C->>M: Submit Booking / Collection Request
    M->>S: Notify Shop of Customer Booking
    S->>M: Confirm Availability & Reserve Item
    M->>C: Issue Collection Pass with Inspection Code
    C->>P: Visit Showroom & Present Inspection Pass
    P->>C: Physical Karatmeter / Hallmark Inspection
    P->>M: Record Verified Handover & Collection
    M-->>C: Order Completed & Verified Review Enabled
```

### 4.2 Custom Design & Quotation Workflow
```mermaid
sequenceDiagram
    autonumber
    actor C as Customer
    participant M as Platform Engine
    participant J as Jeweller

    C->>M: Submit Custom Design Brief (Images, Target Weight, Purity)
    M->>J: Route Private Enquiry to Selected Jewellers
    J->>M: Build Structured Quotation (Metal, Making, Stones, GST)
    M-->>C: Deliver Private Quotation with Snapshot Lock
    C->>M: Accept Quotation within Validity Window
    M->>J: Issue Production Commitment Notification
```

---

## 5. Discovery & Merchandising Features

1. **Precision Faceted Search:**
   - Purity Filter: 24K (999), 22K (916), 18K (750), 14K (585).
   - Jewellery Category Taxonomy: Necklaces, Rings, Bangles, Bracelets, Mangalsutras, Pendants, Nose Jewellery, Bridal Sets, Men's Jewellery.
   - Locality & Distance: Nagpur central markets (Dharampeth, Itwari, Sadar, Sitabuldi, etc.).
   - Stone Specification: Natural diamonds, Lab-grown diamonds, Polki/Kundan, Gemstones, Plain Gold.
2. **Cross-Shop Comparison Engine:**
   - Side-by-side comparison matrix comparing gross weight, net metal weight, purity certification, making charge structure, and showroom location.
3. **Purity & Trust Indicators:**
   - Prominent BIS hallmark badges, Karatmeter availability indicators, and verified jeweller longevity badges.

---

## 6. Visual Identity & Design Direction

AURIVON maintains the warm, high-trust luxury visual language established in `02-design/SwarnaSetu_DESIGN_RULEBOOK_v1.0.md`:

### 6.1 Color Palette
- **Warm Canvas:** `#FAF8F5` (Off-white canvas)
- **Surfaces:** `#FFFFFF` (Card paper), `#F5F0E6` (Cream secondary surface)
- **Borders & Dividers:** `#ECE5D6` (Deeper cream line)
- **Primary Ink:** `#1C1917` (High-contrast charcoal black)
- **Secondary Ink:** `#3C3732` (Subtle charcoal)
- **Muted Labels:** `#70695E` (Warm stone muted text)
- **Champagne Gold:** `#B38738` (Primary brand accent)
- **Gold Hover / Active:** `#966F2A` / `#7A581C`
- **Soft Gold Glow:** `#F4EAD4` / `#FBF7EE`
- **Burgundy Heritage Accent:** `#722631` (Deep royal accent for premium markers)
- **Semantic Status Tones:** Green (`#2B664B`), Red (`#A83838`), Informational Blue (`#2F597A`)

### 6.2 Typography
- **Headlines & Editorial Display:** `Cormorant Garamond` (Serif elegance for collection titles and high-impact hero headings).
- **Brand Wordmark & Accents:** `Cinzel` (Classical proportions for badges and luxury insignia).
- **Interface & Operational Typography:** `Plus Jakarta Sans` (Clean, highly legible geometric sans-serif for forms, data tables, labels, pricing calculations, and navigation).

---

## 7. Technical Architecture & Implementation Baseline

```
┌────────────────────────────────────────────────────────────────────────┐
│                        NEXT.JS 16 APPLICATION                          │
│                                                                        │
│   ┌────────────────────────────────────────────────────────────────┐   │
│   │               Next.js Edge Middleware Proxy                    │   │
│   │         (Session Cookie Sync & Zero-Trust Route Guards)        │   │
│   └───────────────────────────────┬────────────────────────────────┘   │
│                                   │                                    │
│   ┌───────────────────────────────▼────────────────────────────────┐   │
│   │      Server Components, Server Actions & Route Handlers        │   │
│   │       (lib/auth/session.ts, lib/env.server.ts, lib/db.ts)      │   │
│   └───────────────┬────────────────────────────────┬───────────────┘   │
└───────────────────┼────────────────────────────────┼───────────────────┘
                    │                                │
                    ▼                                ▼
       ┌────────────────────────┐       ┌────────────────────────┐
       │   SUPABASE AUTH SSR    │       │   POSTGRESQL 17 (DB)   │
       │   (GoTrue Service)     │       │   (Prisma ORM 6.19)    │
       │  • HTTP-only Cookies   │       │  • 14 Foundation Tables│
       │  • Zero-token Browser  │       │  • Row-Level Security  │
       │  • Role Token Exchange │       │  • Append-Only Triggers│
       └────────────────────────┘       └────────────────────────┘
```

### 7.1 Verified Foundation Modules (Status as of v1.0)
- **Module 01 (Baseline & Invariant Harness):**
  - Next.js 16.4.5 Turbopack runtime, React 19, TypeScript 5.8.
  - Zod environment validators (`lib/env.server.ts`, `lib/env.client.ts`).
  - Vitest test runner with dynamic invariant testing.
- **Module 02 (Database Foundation & RLS):**
  - PostgreSQL 17 on Local Supabase Docker environment (`127.0.0.1:54322`).
  - 14 foundation tables mapped via Prisma ORM (`prisma/schema.prisma`).
  - Strict append-only trigger on `public.audit_logs` rejecting `UPDATE` and `DELETE`.
  - Comprehensive Row-Level Security (RLS) policies and helper functions.
- **Module 03 (Authentication & Identity Foundation):**
  - `@supabase/ssr` with HTTP-only, `SameSite=Lax` cookies.
  - Edge `middleware.ts` protecting `/customer/*`, `/seller/*`, and `/admin/*`.
  - Open-redirect protection (`sanitizeReturnUrl`).
  - Server-side session, profile, and active shop membership resolution.

---

## 8. Launch Boundaries & Scope Constraints

To prevent speculative feature creep, the project operates under strict scope boundaries:

### 8.1 In-Scope for Initial Launch
- Full customer storefront with responsive mobile-friendly UI.
- Multi-shop discovery, shop profile pages, and category filters.
- Jeweller portal with shop profile, branch, and catalogue management.
- Custom jewellery design enquiry and private quotation builder.
- In-store collection pass reservation and collection confirmation.
- Platform admin onboarding verification, moderation, and maintenance controls.
- Local Supabase database migrations, seeds, and RLS policies.

### 8.2 Strictly Deferred (Out of Scope for Initial Launch)
- **Payment Gateway Integration:** No online payment gateway (Stripe/Razorpay) in current launch.
- **Automated Gateway Refunds:** Refund records are tracked administratively; gateway execution is deferred.
- **Home Delivery & Courier Logistics:** No shipping partner APIs, tracking webhooks, or delivery transit insurance.
- **Microservices Architecture:** Retained as a single, maintainable modular monolith.
- **Dedicated External Search Cluster:** Defer Elasticsearch/Algolia; PostgreSQL full-text and indexed filters provide required launch performance.

---

## 9. Register of Unresolved Business Decisions (The 23 Worksheets)

The following 23 business decisions are formally recorded in `03-architecture`. They remain under review and must not be treated as approved until explicit sign-off:

| Decision ID | Domain | Current Technical Treatment | Status |
| :--- | :--- | :--- | :--- |
| **01** | Marketplace Role & Seller of Record | Jeweller treated as seller of record; legal contract pending | **Review / Open** |
| **02** | Multi-Shop Cart & Order Splitting | Orders partition strictly per shop; unified cart deferred | **Review / Open** |
| **03** | Gold Rate Formula & Quote Validity | Hybrid gold rate model proposed; manual override supported | **Review / Open** |
| **04** | Catalogue Taxonomy & Purity Attributes | 13 standard categories seeded as DRAFT; hallmark recorded | **Review / Open** |
| **05** | Inventory & Stock Reservation Rules | Availability status tracked; hard locking deferred | **Review / Open** |
| **06** | Shop Branches & In-Store Collection | Multi-branch schema active; collection counters supported | **Review / Open** |
| **07** | Customer Authentication & Identity | Supabase Auth SSR implemented with phone/email support | **Foundation Implemented** |
| **08** | Shop Staff Roles & RBAC Matrix | Owner/Manager/Staff roles mapped with explicit permissions | **Foundation Implemented** |
| **09** | Search Ranking & Promoted Listings | Chronological / locality ranking; sponsored boost deferred | **Review / Open** |
| **10** | Customer Communication & Messaging | Platform-mediated enquiries; live chat provider deferred | **Review / Open** |
| **11** | Reviews, Ratings & Dispute SLA | Reviews permitted only on verified collected orders | **Review / Open** |
| **12** | Cancellations & Refund Policies | Administrative refund logs implemented; gateway deferred | **Review / Open** |
| **13** | Media Storage & Watermarking | S3-compatible Supabase Storage planned; video deferred | **Review / Open** |
| **14** | Wishlist & Product Comparison | Server-side comparison matrix; guest sync planned | **Review / Open** |
| **15** | Notifications & Alert Channels | Resend candidate for email; SMS/WhatsApp unselected | **Review / Open** |
| **16** | Analytics & Business Intelligence | Shop-scoped metrics separated from platform analytics | **Review / Open** |
| **17** | SEO, OpenGraph & Public Slugs | SSR friendly URLs (`/shops/[slug]`, `/category/[slug]`) | **Review / Open** |
| **18** | Platform Admin Audit & Safety | Append-only trigger and per-portal maintenance active | **Foundation Implemented** |
| **19** | Performance, Caching & Scaling | Prisma singleton connection pool; Turbopack static caching | **Foundation Implemented** |
| **20** | Security, Privacy & RLS Policies | RLS active on all 14 tables; zero client localStorage | **Foundation Implemented** |
| **21** | External Integrations & Providers | External dependencies minimised; webhooks deferred | **Review / Open** |
| **22** | Disaster Recovery & Backup Plan | Supabase automated point-in-time backups specified | **Review / Open** |
| **23** | Legal Policies, Terms & Compliance | Draft terms in place; specialist legal review required | **Review / Open** |

---

## 10. Development Roadmap & Phasing

```mermaid
gantt
    title AURIVON Progressive Module Roadmap
    dateFormat  YYYY-MM-DD
    section Foundation (Completed)
    Module 01 - Baseline & Invariants :done, m1, 2026-11-01, 2026-11-05
    Module 02 - Database & RLS Foundation :done, m2, 2026-11-05, 2026-11-06
    Module 03 - Auth SSR & Session Guards :done, m3, 2026-11-06, 2026-11-07
    section Core Operations (Planned)
    Module 04 - Shop Onboarding & Jeweller Mgmt :active, m4, 2026-11-08, 2026-11-12
    Module 05 - Product Catalogue & Taxonomy :m5, 2026-11-13, 2026-11-17
    Module 06 - Search, Filter & Comparison :m6, 2026-11-18, 2026-11-22
    Module 07 - Enquiries & Custom Quotations :m7, 2026-11-23, 2026-11-27
    section Governance & Hardening
    Module 08 - Admin Governance & Moderation :m8, 2026-11-28, 2026-12-02
    Module 09 - Production Hardening & Launch :m9, 2026-12-03, 2026-12-10
```

---

## 11. Development Governance & Invariants

All ongoing and future module implementations must strictly respect the following operating governance:
1. **Branch Hygiene:** Implementation must proceed on dedicated `foundation/*` or `feature/*` branches. Never push directly to `main` without review.
2. **Strict Test Passing:** All 46 Vitest tests and 10 operational invariant checks must pass with zero errors, zero warnings, and zero regressions before any commit.
3. **Whitelist Control:** No file outside an explicitly approved batch whitelist may be created or modified.
4. **Zero-Trust Database Invariants:** RLS must remain enabled on all tables; passwords must never be stored in custom tables; audit logs must remain strictly append-only.
5. **No Speculative Decisions:** Open business decisions must not be preemptively closed in code without product owner sign-off.

---

## 12. Approval and Change Control

| Revision | Date | Author | Description of Changes | Status |
| :--- | :--- | :--- | :--- | :--- |
| **v0.1** | 2026-11-04 | System Planning | Initial architecture draft under codename SwarnaSetu. | Superseded |
| **v1.0** | 2026-11-07 | Antigravity AI / PO | Formal integration of AURIVON Master Blueprint v1.0. Baseline established for Modules 01–09. | **APPROVED** |

