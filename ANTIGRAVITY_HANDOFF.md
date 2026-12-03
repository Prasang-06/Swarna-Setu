# Antigravity Handoff — AURIVON

This folder contains the AURIVON multi-vendor jewellery marketplace codebase (`04-development/Swarna-Setu`). Inspect existing architecture, database schemas, RLS policies, and approved product baselines before making changes.

## First steps

1. Read `README.md`, `docs/product/AURIVON_MASTER_BLUEPRINT_v1.0.md`, and `docs/product/AURIVON_FEATURE_GAP_ANALYSIS_v1.5.md`.
2. Verify local Supabase/Docker is running and inspect `prisma/schema.prisma`, `actions/`, `lib/`, `app/`, and `components/`.
3. Run `npm install`, then `npm run dev`.
4. Open the customer storefront at `/`, jeweller portal at `/seller/login`, governance portal at `/admin/login`, and customer portal at `/customer/account`.
5. Run `npx tsc --noEmit`, `npm run lint`, `npm test`, and `npm run build` before finalizing changes.

## Current architecture

- Next.js App Router + React + TypeScript (`app/`, `components/`).
- Server Actions & domain services in `actions/` and `lib/` backed by PostgreSQL + Prisma (`prisma/schema.prisma`).
- Supabase Auth SSR HTTP-only sessions and three-portal route isolation via `middleware.ts` and `lib/auth/`.
- Brand visual tokens defined in `app/globals.css` (`#FAF8F5` background, `#B38738` gold accent, `#722631` burgundy accent, with `Cormorant Garamond`, `Cinzel`, and `Plus Jakarta Sans`).
- Web app manifest (`app/manifest.ts`), SVG icon (`public/favicon.svg`), dynamic SEO metadata, and JSON-LD structured data under `lib/seo/`.

## Critical product & engineering rules to preserve

- Every customer-facing page, metadata tag, structured data payload, notification, and legal disclosure must present **AURIVON** as the exclusive marketplace brand.
- Maintain strict role-based separation and shop-level tenant isolation across Customer, Jeweller, and Admin portals.
- Never bypass server-side authorization guards, PostgreSQL RLS, or private storage access checks for KYC and unpublished media.
- Preserve existing database records, migrations (`supabase/migrations/`), legacy browser compatibility keys, and approved historical specification docs under `docs/product/`.
