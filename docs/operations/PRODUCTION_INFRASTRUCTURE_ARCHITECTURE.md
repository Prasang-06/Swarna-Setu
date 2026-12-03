# AURIVON — Production Infrastructure Architecture
**Document Version:** 1.0.0  
**Scope:** Module 14A — Production Infrastructure Design & Specification  
**Marketplace Brand:** AURIVON  
**Target Region:** India (Primary: AWS Mumbai `ap-south-1`)  

---

## 1. Executive Summary & Architectural Overview

AURIVON is a high-value, multi-vendor fine jewellery and bullion marketplace operating in India. The infrastructure architecture must satisfy four primary pillars:
1. **Zero-Trust Security & PII Protection:** High-value bullion transactions, government KYC documents (GSTIN, PAN, BIS hallmark licenses), and customer home delivery addresses demand strict isolation, cryptographic validation, and granular Row-Level Security (RLS).
2. **Sub-Second Responsiveness Across India:** Fine jewellery discovery, catalogue filtering, and live gold rate updates require edge caching and low-latency database connectivity in the Mumbai geographic region.
3. **Data Immutability & Audit Integrity:** Orders, inventory movements, status histories, and administrative audit logs are append-only ledgers enforced by database triggers.
4. **Decoupled Asynchronous Reliability:** Outbound customer notifications, invoice generation, subscription recurring charges, and courier webhook processing operate via database-backed transactional outboxes with automated retries and dead-letter queueing.

```
┌───────────────────────────────────────────────────────────────────────────────────┐
│                                   CLIENT LAYER                                    │
│   Web Browsers (Desktop & Mobile) · PWA Offline Manifest · Search Engine Crawlers │
└────────────────────────────────────────┬──────────────────────────────────────────┘
                                         │ HTTPS / TLS 1.3
                                         ▼
┌───────────────────────────────────────────────────────────────────────────────────┐
│                           EDGE & CDN ROUTING (Cloudflare / Vercel Edge)           │
│   - Global Anycast CDN (Static Assets, Optimised WebP/AVIF Images, Cached CSS/JS) │
│   - DDoS Shield & Web Application Firewall (WAF)                                 │
│   - Security Headers (HSTS, CSP, X-Frame-Options DENY, nosniff)                  │
└────────────────────────────────────────┬──────────────────────────────────────────┘
                                         │
                                         ▼
┌───────────────────────────────────────────────────────────────────────────────────┐
│                   COMPUTE LAYER: Next.js 16 App Router (Node.js 22 LTS)          │
│   - Server-Side Rendering (SSR) & Dynamic Catalogue Generation                    │
│   - Server Actions Boundary (Authenticated & RBAC Enforced)                       │
│   - Edge Proxy Middleware (Security Headers, Route Classification)                │
│   - REST Route Handlers (Health Probes, Webhooks, Outbox Processing)              │
└───────────────────┬───────────────────────────────────────────┬───────────────────┘
                    │                                           │
         SQL Queries via Pooler                      Auth & Storage APIs
                    ▼                                           ▼
┌───────────────────────────────────────┐   ┌───────────────────────────────────────┐
│         DATABASE CLUSTER (ap-south-1) │   │     SUPABASE MANAGED SERVICES         │
│   - PostgreSQL 17 (Master + Standby)  │   │   - Supabase Auth (GoTrue + SSR)      │
│   - Supavisor / PgBouncer Pooler      │   │   - Google OAuth Provider             │
│   - 19 Reconciled Migrations          │   │   - Storage: Public Product Media     │
│   - Row-Level Security (RLS) Forced   │   │   - Storage: Private KYC Vault        │
│   - Append-Only Audit & Order Triggers│   │   - Realtime Engine (Order Statuses)  │
└───────────────────┬───────────────────┘   └───────────────────────────────────────┘
                    │
                    ▼
┌───────────────────────────────────────────────────────────────────────────────────┐
│                   EXTERNAL INTEGRATIONS & BACKGROUND SERVICES                     │
│   - Google OAuth 2.0 Identity Provider                                            │
│   - Licensed Gold Rate Provider Feed (IBJA API)                                   │
│   - Insured Valuables Couriers (Blue Dart Apex, Sequel Logistics, Delhivery)      │
│   - Transactional Email / SMS Gateways (Resend / AWS SES / Msg91)                 │
└───────────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Compute Layer Evaluation & Hosting Options

### Option A: Vercel Enterprise (Recommended for Agility & Edge Performance)
- **Architecture:** Managed serverless and edge compute running Next.js 16 natively.
- **Strengths:**
  - Zero-maintenance CI/CD pipeline integrated directly into GitHub repository.
  - Native optimization for Next.js App Router, Turbopack, and React 19 Server Actions.
  - Automatic worldwide CDN distribution with Edge image optimization.
  - Instant branch preview environments for stakeholder reviews.
- **Trade-offs:**
  - Higher bandwidth and invocation costs at hyper-scale.
  - Cold starts on infrequently accessed administrative API endpoints (mitigated by configuring minimum warm instances).

### Option B: AWS ECS Fargate Containerized (Recommended for Enterprise Compliance)
- **Architecture:** Next.js standalone output packaged into a hardened Docker container, deployed across multiple Availability Zones in `ap-south-1` behind an AWS Application Load Balancer (ALB).
- **Strengths:**
  - Dedicated VPC peering with AWS RDS PostgreSQL or self-hosted Supabase.
  - Predictable pricing under heavy compute loads.
  - Complete control over container lifecycle, memory allocations, and network boundaries.
- **Trade-offs:**
  - High operational complexity: Requires Terraform/CloudFormation, ALB configuration, AWS ACM certificates, CloudWatch alarms, and manual container scaling policies.

### Recommendation
For the initial production launch of AURIVON, deploy compute on **Vercel** configured to route all server-side rendering and database queries directly to an **AWS Mumbai (`ap-south-1`)** database cluster. This delivers immediate developer agility, sub-100ms cold starts, and zero DevOps overhead while keeping all sensitive customer jewellery records within Indian borders.

---

## 3. Database Layer Architecture (PostgreSQL 17)

### A. Connection Pooling (Supavisor / PgBouncer)
Prisma Client running within serverless compute environments can rapidly exhaust database connection limits.
- **Port 6543 (Transaction Mode):** Application runtime connection string (`DATABASE_URL`). Reuses pool connections across server actions and route handlers.
- **Port 5432 (Session Mode):** Direct connection string (`DIRECT_URL`). Used exclusively during deployment for Prisma schema migrations (`prisma migrate deploy`) and CLI operations requiring session-level DDL locks.

### B. High Availability & Disaster Recovery
- **Multi-AZ Deployment:** Primary database in `ap-south-1a` with synchronous hot-standby replication to `ap-south-1b`. Automatic failover within 30 seconds.
- **Continuous WAL Archiving:** Point-in-Time Recovery (PITR) enabled with a 30-day retention window.
- **Connection Capacity:** Sized for 150 pooled connections with a maximum of 500 pooler client allocations.

---

## 4. Identity & Authentication Layer

- **Supabase Auth (GoTrue):** Decoupled authentication microservice managing session cookies, password hashing (bcrypt), token rotation, and JWT signing.
- **Google OAuth 2.0 Integration:**
  - Client credentials configured in Google Cloud Console.
  - Callback endpoint at `/auth/callback` handles authorization code exchange, profile auto-provisioning, role enforcement, and suspended user rejection.
  - Zero admin privilege escalation: Google accounts default to standard customer privileges; showroom ownership and administrative access strictly require database-verified assignments.
- **Account Suspension Guard:** Real-time database checks in `lib/auth/session.ts` and database security definer functions (`is_active_profile`) immediately revoke access upon administrative suspension, invalidating unexpired client tokens.

---

## 5. Storage Architecture & Bucket Policies

1. **`product-media` (Public Bucket):**
   - Stores approved jewellery photography, CAD models, and showroom hero banners.
   - Read access: Publicly readable via CDN with long-lived cache headers (`Cache-Control: public, max-age=31536000, immutable`).
   - Write access: Restricted to verified jeweller showroom members for their own `shop_id` path prefix.
2. **`kyc-vault` (Private Bucket):**
   - Stores confidential business compliance records (GSTIN certificates, PAN cards, BIS hallmark certificates, partner Aadhaar IDs).
   - Read access: Zero public access. Download requires short-lived presigned URLs (60-second expiration) generated strictly via authorized admin actions (`/api/kyc/[...path]`).
   - Magic Bytes Validation: Validates JPEG, PNG, WebP, and PDF headers. Strictly rejects SVG uploads to eliminate Stored Cross-Site Scripting (XSS).

---

## 6. Asynchronous Background Jobs & Outbox Processing

AURIVON avoids external message broker dependencies (e.g., RabbitMQ, Celery) for baseline operations by employing the reliable **Database Transactional Outbox Pattern**:
- **Notification Outbox (`notifications_outbox` table):** Order milestones, quotation alerts, and delivery events are written within the same database transaction that updates the domain entity.
- **Cron Worker (`/api/notifications/process-outbox`):**
  - Secured via `CRON_SECRET` bearer token authentication.
  - Executed every 60 seconds via Vercel Cron or AWS EventBridge.
  - Leases pending events using `FOR UPDATE SKIP LOCKED`.
  - Dispatches emails through configured provider (Resend / AWS SES) with exponential backoff retries (max 5 attempts).
  - Failed events transition to `dead_letter` status with full stack traces for administrative investigation.
