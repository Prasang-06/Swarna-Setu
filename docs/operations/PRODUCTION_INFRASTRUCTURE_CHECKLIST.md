# AURIVON — Production Infrastructure Checklist & Operational Readiness
**Document Version:** 1.0.0  
**Scope:** Module 14A — Pre-Launch Infrastructure Verification & Founder Approvals  
**Marketplace Brand:** AURIVON  

---

## 1. Pre-Launch Verification Matrix

### A. Compute & Application Layer
- [x] **Next.js 16 App Router Build:** Clean compilation with Turbopack across all 38 routes (`npm run build`).
- [x] **TypeScript Strict Mode:** Zero type errors (`npx tsc --noEmit`).
- [x] **ESLint Linting Standards:** Zero lint errors or warnings (`npm run lint`).
- [x] **Edge Security Headers:** Strict Content Security Policy (CSP), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, and `HSTS` applied via Next.js middleware.
- [ ] **Hosting Account Provisioning:** Awaiting founder choice between Vercel Enterprise vs AWS ECS Fargate.

### B. Database & Connection Pooling
- [x] **19 Reconciled Migrations:** All migrations tracked and validated in schema ledger.
- [x] **Connection Pooling Configured:** Transaction mode (port 6543) for runtime, session mode (port 5432) for DDL migrations.
- [x] **Append-Only Triggers Active:** Immutability verified on `audit_logs`, `order_status_history`, and `inventory_movements`.
- [x] **Table Grants Hardened:** Revoked direct `INSERT, UPDATE, DELETE, TRUNCATE` privileges from `anon` and `authenticated` roles.
- [ ] **Production Database Cluster Provisioning:** Awaiting founder approval on AWS Mumbai multi-AZ instance sizing.

### C. Authentication & Google OAuth
- [x] **Supabase Auth SSR Cookie Integration:** Secure cookie handling with automatic token rotation.
- [x] **Google OAuth Button & UI:** Polished "Continue with Google" buttons integrated on Customer, Seller, and Admin login/registration views.
- [x] **OAuth Callback Route (`/auth/callback`):** Implemented with error handling, profile auto-provisioning, suspended account blocking, and role validation.
- [x] **Zero Admin Escalation:** Regular Google accounts cannot claim administrative or showroom ownership privileges.
- [ ] **Google Cloud Console OAuth Client:** Manual creation of production OAuth client ID and secret in Google Cloud Console.
- [ ] **Supabase Provider Activation:** Toggling Google provider in production Supabase Dashboard.

### D. Storage & KYC Security
- [x] **Public / Private Bucket Isolation:** `product-media` (public CDN) separated from `kyc-vault` (private presigned access).
- [x] **Magic Bytes File Validation:** Verified on JPEG, PNG, WebP, and PDF; SVG rejected to prevent Stored XSS.
- [ ] **Production Storage Quota Allocation:** Sizing storage tiers for high-resolution jewellery photography.

### E. Background Jobs & Outbox Processing
- [x] **Transactional Outbox Implemented:** Events stored atomically in `notifications_outbox`.
- [x] **Scheduled Worker Endpoint:** `/api/notifications/process-outbox` protected via Bearer `CRON_SECRET`.
- [ ] **Production Email Provider Credentials:** Provisioning Resend or AWS SES credentials.

### F. Domain, DNS & SSL
- [x] **Canonical Domain Plan:** Enforcing `https://aurivon.com` with 301 redirects from `www.aurivon.com`.
- [x] **Webhook URL Registry:** Endpoints defined for payments, courier tracking, and outbox schedulers.
- [ ] **Production DNS Records Configured:** Awaiting domain registrar access and DNS entry creation.

---

## 2. Unresolved Founder Decisions Matrix (13 Strategic Items)

Prior to initiating Module 14B (Production Environment Provisioning) or launching commercial operations, the platform founder must formally review and approve the following 13 decisions:

| # | Strategic Choice | Options Available | Recommended Choice |
| :--- | :--- | :--- | :--- |
| **01** | **Compute Hosting Provider** | Vercel Enterprise vs AWS ECS Fargate vs DigitalOcean | **Vercel Enterprise** (Native App Router speed) |
| **02** | **Production Database Host & Region** | AWS Mumbai (`ap-south-1`) vs Supabase Cloud Team Tier | **AWS Mumbai (`ap-south-1`)** (Data sovereignty) |
| **03** | **Production Supabase Project** | Separate Dedicated Team Project (`aurivon-prod`) | **Separate Production Project** (Strict isolation) |
| **04** | **Transactional Email Service** | Resend vs AWS SES vs SendGrid | **Resend** (High deliverability & developer DX) |
| **05** | **SMS & OTP Gateway for India** | Msg91 vs Twilio vs AWS SNS | **Msg91** (DLT compliance & low-latency India routes) |
| **06** | **Payment Gateway Partner** | Razorpay vs Cashfree vs Stripe India | **Razorpay** (Broadest UPI & card coverage) |
| **07** | **Secured Valuables Courier Master Contract** | Sequel Logistics vs BVC Logistics vs Blue Dart Apex | **Sequel Secure + Blue Dart Apex** (Hybrid routing) |
| **08** | **Transit Insurance Provider** | Carrier-bundled vs Open Marine Cargo Policy | **Open Marine Cargo Policy** (Lower rate for volume) |
| **09** | **Live Gold Rate Provider** | IBJA Licensed Feed vs BullionDesk | **IBJA Licensed Feed** (Standard benchmark in India) |
| **10** | **Application Monitoring & APM** | Datadog vs Sentry + BetterStack vs AWS CloudWatch | **Sentry + BetterStack** (Exception & uptime alerting) |
| **11** | **Backup Retention Policy & Budget** | 30-Day PITR + 7-Year Annual Archive vs Minimum 7 Days | **30-Day PITR + 7-Year WORM** (Regulatory standard) |
| **12** | **Multi-Pod Distributed Rate Limiter** | Redis (Upstash Serverless vs AWS ElastiCache) | **Upstash Redis Serverless** (Zero maintenance) |
| **13** | **Maximum Delivery Consignment Ceiling** | ₹200,000 vs ₹500,000 vs ₹1,000,000 | **₹500,000** (Balances safety with luxury ticket size) |
