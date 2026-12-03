# AURIVON — Deployment Architecture, DNS & CI/CD Pipeline
**Document Version:** 1.0.0  
**Scope:** Module 14A — Controlled Release Process, DNS Configuration & CI/CD  
**Marketplace Brand:** AURIVON  

---

## 1. Zero-Downtime Release Strategy

AURIVON uses an atomic, zero-downtime deployment strategy. At no point during software updates or database migrations will customer transactions, order placements, or showroom collections be interrupted.

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                          CI/CD RELEASE LIFECYCLE                            │
│                                                                             │
│  [Commit/PR] ──► [Lint & Typecheck] ──► [Test Suite] ──► [Next.js Build]    │
│                                                                │            │
│                                                                ▼            │
│  [Post-Deploy Health Check] ◄── [Traffic Shift] ◄── [Manual Approval Gate] │
│              │                                                              │
│              ▼ (If probe fails)                                             │
│       [Instant Rollback]                                                    │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Domain & DNS Architecture

### A. Hostname Allocation & 301 Canonical Strategy
- **Primary Canonical Domain:** `https://aurivon.com`
- **Secondary Hostname:** `https://www.aurivon.com`
- **Canonical Enforcement:** Cloudflare / Edge rules enforce permanent `HTTP 301 Moved Permanently` redirects from `www.aurivon.com` to `aurivon.com`, consolidating SEO search authority.
- **Strict HTTPS:** Enforced via Edge HSTS header:
  ```http
  Strict-Transport-Security: max-age=31536000; includeSubDomains; preload
  ```

### B. Production DNS Record Specifications

| Type | Name / Host | Target / Value | TTL | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| **A / ALIAS** | `@` (`aurivon.com`) | `76.76.21.21` (or provider Anycast IP) | Auto / 300 | Primary apex web routing |
| **CNAME** | `www` | `cname.vercel-dns.com` (or provider edge) | Auto / 300 | WWW subdomain canonical redirect |
| **CNAME** | `auth` (Optional) | `<project-ref>.supabase.co` | Auto / 300 | Custom Supabase Auth domain (e.g. `auth.aurivon.com`) |
| **TXT** | `@` | `v=spf1 include:_spf.resend.com ~all` | 3600 | SPF email anti-spoofing record |
| **TXT** | `resend._domainkey` | `k=rsa; p=[PUBLIC_KEY_RECORD]` | 3600 | DKIM cryptographic signature verification |
| **TXT** | `_dmarc` | `v=DMARC1; p=reject; rua=mailto:dmarc@aurivon.com` | 3600 | DMARC policy enforcement |
| **TXT** | `@` | `google-site-verification=[TOKEN]` | 3600 | Google Search Console verification |

---

## 3. Production Callback & Webhook URL Registry

| Service | Protocol / Method | Production Endpoint URL | Authentication & Security |
| :--- | :--- | :--- | :--- |
| **Google Cloud OAuth** | HTTP Redirect | `https://<ref>.supabase.co/auth/v1/callback` | OAuth 2.0 Client Secret in Supabase |
| **AURIVON Auth SSR** | HTTP GET | `https://aurivon.com/auth/callback` | PKCE Authorization Code Exchange |
| **Payment Gateway** | HTTP POST | `https://aurivon.com/api/payments/webhook` | HMAC-SHA256 Signature + Unique Event ID |
| **Courier Logistics** | HTTP POST | `https://aurivon.com/api/fulfilment/webhook/[provider]` | HMAC-SHA256 Signature + DB Deduplication |
| **Outbox Processor** | HTTP GET/POST | `https://aurivon.com/api/notifications/process-outbox` | Bearer `CRON_SECRET` Header |
| **Subscription Scheduler** | HTTP GET/POST | `https://aurivon.com/api/subscriptions/process-renewals` | Bearer `CRON_SECRET` Header |
| **Health Probe** | HTTP GET | `https://aurivon.com/api/health` | Public `200 OK` (Cache-Control: no-store) |

---

## 4. CI/CD Pipeline Specification (GitHub Actions)

Production releases must pass 10 automated quality gates and require an explicit manual human approval:

1. **Step 1: Dependency Integrity:** `npm ci --prefer-offline` with lockfile verification.
2. **Step 2: TypeScript Compilation:** `npx tsc --noEmit` (Must exit code 0).
3. **Step 3: ESLint Static Analysis:** `npm run lint` (Zero warnings/errors permitted).
4. **Step 4: Unit & Integration Tests:** `npx vitest run` across all 35 test suites.
5. **Step 5: Production Build:** `npm run build` validating all 38 App Router pages and route handlers.
6. **Step 6: Migration Review:** Review pending SQL files against PostgreSQL schema catalog.
7. **Step 7: Security Audit:** `npm audit --omit=dev --audit-level=high`.
8. **Step 8: Manual Founder Approval Gate:** Release paused until designated release manager reviews deployment summary.
9. **Step 9: Atomic Traffic Cutover:** Deploy compute assets and verify `/api/health`.
10. **Step 10: Rollback Trigger:** If post-deployment probe fails or error rate exceeds 0.5% within 5 minutes, automatically revert DNS/edge pointer to previous immutable build hash.
