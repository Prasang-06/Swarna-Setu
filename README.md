# AURIVON — Multi-Vendor Jewellery Marketplace

AURIVON is an Indian multi-vendor fine jewellery discovery and showroom enquiry marketplace built with Next.js App Router, React, TypeScript, PostgreSQL, Prisma, and Supabase Auth SSR.

> **Repository Path Note:** The local workspace directory (`04-development/Swarna-Setu`) and internal package/database identifiers retain their initial repository slug for environment and migration compatibility, while the official and exclusive product brand is **AURIVON**.

## Included architecture (Modules 01–06)

- **Customer Discovery Storefront (`/`, `/search`, `/category/[slug]`, `/product/[id]`, `/shops/[slug]`, `/compare`):** Database-backed search, category/subcategory inheritance filtering, dynamic spec comparison, wishlist syncing, recently viewed tracking, and direct showroom enquiry workflows.
- **Technical SEO & Brand Metadata:** Server-rendered dynamic metadata, canonical URLs, JSON-LD (`Organization`, `WebSite`, `Product`, `JewelryStore`, `CollectionPage`, `BreadcrumbList`), dynamic `/sitemap.xml`, `/robots.txt`, and `/manifest.webmanifest`.
- **Customer Portal (`/customer/*`, `/account`):** Authenticated customer account, enquiry history, quotations view, saved wishlist, and privacy/grievance support.
- **Jeweller Partner Portal (`/seller/*`):** Showroom onboarding & KYC vault (`/seller/onboarding`), multi-branch counter management, role-based team invitations & permissions, catalogue & CSV inventory workflows, and customer enquiry/quotation handling.
- **Platform Governance Portal (`/admin/*`):** Administrative showroom verification, catalogue moderation, category/attribute management, user oversight, immutable audit ledger inspection, and CSV governance exports.
- **PostgreSQL + Prisma + Supabase Auth SSR + RLS:** Strict three-portal session separation, tenant isolation across showrooms, and private storage bucket proxying for KYC and unpublished media.

## Run locally

Requirements: Node.js 22+, npm, and local Supabase / Docker Postgres configured via `.env` / `.env.local`.

```bash
npm install
npm run dev
```

Then open `http://localhost:3000`.

Verify types, linting, automated tests, and production build:

```bash
npx tsc --noEmit
npm run lint
npm test
npm run build
```

## Key routes

- `/` — AURIVON customer discovery marketplace
- `/search` & `/category/[slug]` — Jewellery discovery and faceted attribute search
- `/shops/batukbhai-sons` & `/shops/rokde-jewellers` — Public verified showroom storefronts
- `/compare` — Side-by-side jewellery specification comparison
- `/customer/login` & `/customer/account` — Customer authentication and account portal
- `/seller/login` & `/seller/dashboard` — Jeweller showroom portal
- `/admin/login` & `/admin/dashboard` — Platform governance console
- `/legal/about`, `/legal/terms`, `/legal/policies`, `/legal/privacy`, `/legal/grievance` — Governance & consumer disclosure pages

## Documentation

- **Master Product Baseline:** [`docs/product/AURIVON_MASTER_BLUEPRINT_v1.0.md`](docs/product/AURIVON_MASTER_BLUEPRINT_v1.0.md) — The approved product vision, business model, architecture, and governance baseline for AURIVON.
- **Product Feature Baseline:** [`docs/product/AURIVON_FEATURE_GAP_ANALYSIS_v1.5.md`](docs/product/AURIVON_FEATURE_GAP_ANALYSIS_v1.5.md) — The approved policy-neutral feature baseline, two-layer reality analysis, and technical gap assessment.
- **Architecture Specifications:** Refer to `../../03-architecture/` for domain specifications and open decision registers.

## Environment variables

`.env.example` documents server and public environment variables (`DATABASE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, optional analytics and search console tokens). Never prefix server secrets with `NEXT_PUBLIC_` and never commit credentials to version control.
