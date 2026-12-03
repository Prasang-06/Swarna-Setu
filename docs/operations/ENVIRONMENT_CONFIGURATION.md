# AURIVON — Environment Configuration & Secrets Management
**Document Version:** 1.0.0  
**Scope:** Module 14A — Multi-Tier Environment Strategy & Security Invariants  
**Marketplace Brand:** AURIVON  

---

## 1. Environment Tier Matrix

AURIVON maintains three strictly isolated environments. Cross-environment credential reuse or database mixing is prohibited.

| Environment | Purpose | Database Host | Supabase Project | Domain / URL | Adapters Allowed |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Local Development** | Engineering, local tests, migrations | Docker container `supabase_db_Swarna-Setu` (port 54322) | Local Kong (port 54321) | `http://localhost:3000` | Mock Gateway, Mock Courier, Manual Dispatch |
| **Testing / Staging** | Integration tests, QA audits, partner previews | Dedicated AWS RDS PostgreSQL (Staging) | Staging Supabase (`aurivon-staging`) | `https://staging.aurivon.com` | Sandbox Gateways, Mock / Manual Courier |
| **Production** | Live commercial marketplace | Multi-AZ AWS Mumbai PostgreSQL (Primary + Standby) | Production Supabase (`aurivon-prod`) | `https://aurivon.com` | Live Payment Gateways, Licensed Courier APIs, Manual Dispatch strictly |

---

## 2. Environment Variables Catalog

### A. Core Server Runtime Variables (Server-Only, Never in Browser Bundles)

| Variable Name | Required in Prod? | Type / Format | Purpose | Security Sensitivity |
| :--- | :--- | :--- | :--- | :--- |
| `NODE_ENV` | **Yes** | `production` | Enables React/Next production optimizations & disables mock adapters | High |
| `APP_URL` | **Yes** | URL (e.g. `https://aurivon.com`) | Canonical base URL for redirects, emails, sitemaps, and OAuth | High |
| `DATABASE_URL` | **Yes** | PostgreSQL URI (Port 6543) | Pooled transactional database connection string (Supavisor) | **CRITICAL** (Contains DB Password) |
| `DIRECT_URL` | **Yes** | PostgreSQL URI (Port 5432) | Direct non-pooled connection for Prisma migrations (`migrate deploy`) | **CRITICAL** (Contains DB Password) |
| `SUPABASE_SERVICE_ROLE_KEY` | **Yes** | JWT / Secret String | Privileged service key bypassing RLS for administrative background tasks | **CRITICAL** (Full DB Access) |
| `PAYMENT_WEBHOOK_SECRET` | **Yes** | Min. 32-char Hex/ASCII | HMAC-SHA256 signature verification key for inbound payment webhooks | **CRITICAL** (Prevents Fraudulent Paid Status) |
| `COURIER_WEBHOOK_SECRET` | **Yes** | Min. 32-char Hex/ASCII | HMAC-SHA256 signature verification key for inbound courier tracking events | **CRITICAL** (Prevents Forged Delivery Events) |
| `CRON_SECRET` | **Yes** | Min. 32-char Secret String | Bearer authorization token guarding scheduled outbox background workers | High (Guards Internal Endpoints) |
| `GOLD_RATE_PROVIDER_API_KEY` | Optional | API Key String | Licensed API access key for IBJA gold rate feeds | Medium |
| `RESEND_API_KEY` / `SMTP_PASS` | **Yes** | API Key / Password | Outbound email delivery credentials for customer and seller notices | High |

### B. Client-Visible Variables (Public, Prefixed with `NEXT_PUBLIC_`)

| Variable Name | Required in Prod? | Type / Format | Purpose | Security Notes |
| :--- | :--- | :--- | :--- | :--- |
| `NEXT_PUBLIC_APP_URL` | **Yes** | URL (e.g. `https://aurivon.com`) | Public application URL for client-side navigation and asset paths | Public |
| `NEXT_PUBLIC_SUPABASE_URL` | **Yes** | URL (`https://<ref>.supabase.co`) | Supabase API gateway endpoint | Public |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | **Yes** | Public JWT Key | Public anonymous key scoped strictly by Row-Level Security | Safe for Browser (RLS Enforced) |
| `NEXT_PUBLIC_GA_MEASUREMENT_ID` | Optional | `G-XXXXXXXXXX` | Google Analytics 4 tracking tag (omitted if analytics disabled) | Public |

---

## 3. Strict Security Invariants & Startup Validation

1. **Fail-Fast Configuration Validation (`lib/env.server.ts` & `lib/env.client.ts`):**
   - Both schemas validate environment variables during the server initialization phase using Zod.
   - If a mandatory production variable is missing or malformed, the process crashes immediately with a clean, redacted diagnostic log.
   - Secret values are never printed to console logs or error messages.
2. **Production Mock Adapter Lockdown:**
   - In `lib/payments/service.ts`: Invoking `createPaymentIntent` with `provider: "mock_gateway"` throws a validation error when `NODE_ENV === "production"`.
   - In `lib/fulfilment/courier/registry.ts`: Invoking `getCourierAdapter("mock_courier")` throws a validation error when `NODE_ENV === "production"`.
   - Mocking mechanisms are mathematically barred from executing in the production tier.
3. **AST Build-Time Inlining Protection:**
   - Next.js inlines all `NEXT_PUBLIC_` variables into client JavaScript bundles at compile time.
   - Private secrets must NEVER be prefixed with `NEXT_PUBLIC_`.
   - Client bundle audits verify that zero database connection strings or service-role keys appear in browser chunks.

---

## 4. Secret Storage & Rotation Runbook

- **Hosting Secret Storage:** In production, secrets are injected via the hosting provider's encrypted environment variable store (e.g., Vercel Project Environment Variables / AWS Secrets Manager).
- **Zero Local `.env` Secrets in Git:**
  - `.env`, `.env.local`, `.env.production` are strictly tracked in `.gitignore`.
  - Only safe, placeholder-populated `.env.example` is committed to version control.
- **Rotation Procedure:**
  1. Generate new secret key in target service (e.g. Supabase, Payment Gateway, Mailgun).
  2. Update secret in encrypted production environment store.
  3. Trigger zero-downtime redeployment to reload environment state in running worker processes.
  4. Revoke previous secret key in external provider console after verifying health check.
