# AURIVON — Production Database Architecture & Migration Plan
**Document Version:** 1.0.0  
**Scope:** Module 14A — Production PostgreSQL Management, Pooling & Security  
**Marketplace Brand:** AURIVON  
**Engine:** PostgreSQL 17  

---

## 1. Production Database Specifications

| Parameter | Recommended Specification | Justification |
| :--- | :--- | :--- |
| **Engine Version** | PostgreSQL 17.x | Compatible with existing local Supabase schema, JSONB features & RLS performance |
| **Cloud Region** | AWS Mumbai (`ap-south-1`) | Minimizes network round-trip latency to Indian jeweller showrooms and customers |
| **High Availability** | Multi-AZ Synchronous Replica | Automatic failover to hot standby with zero data loss (RPO = 0) |
| **Storage Architecture** | Auto-expanding SSD (gp3 / io2) | Minimum 100 GB initial, provisioned for 3,000 IOPS and 125 MB/s baseline throughput |
| **Memory Allocation** | 16 GB RAM (Minimum) | Generous `shared_buffers` (4 GB) for caching hot jewellery catalogue and rate records |
| **Connection Pooling** | Supavisor / PgBouncer (Port 6543) | Absorbs concurrent serverless frontend bursts without connection exhaustion |

---

## 2. Connection Pooling Architecture

```
   ┌─────────────────────────────────────────────────────────────┐
   │               Next.js App Serverless Instances              │
   └──────────────────────────────┬──────────────────────────────┘
                                  │
         ┌────────────────────────┴────────────────────────┐
         │                                                 │
         ▼ (Port 6543 - Transaction Mode)                  ▼ (Port 5432 - Direct Session Mode)
┌─────────────────────────────────┐               ┌─────────────────────────────────┐
│     Supavisor Pooler            │               │      Prisma Migration CLI       │
│  - Reuses connections           │               │  - `npx prisma migrate deploy`  │
│  - Active during SSR & Actions  │               │  - Session DDL locks & triggers │
└────────────────┬────────────────┘               └────────────────┬────────────────┘
                 │                                                 │
                 └────────────────────────┬────────────────────────┘
                                          │
                                          ▼
                         ┌─────────────────────────────────┐
                         │   PostgreSQL 17 Database Engine │
                         │   - 19 Reconciled Migrations    │
                         │   - Row-Level Security (RLS)    │
                         │   - Append-Only Audit Triggers  │
                         └─────────────────────────────────┘
```

- **`DATABASE_URL` (Port 6543):** Transaction mode pooling. Used by Prisma Client for all application-level queries.
- **`DIRECT_URL` (Port 5432):** Direct session connection. Used strictly by CI/CD migration runners executing schema DDL statements requiring session-level locks.

---

## 3. Migration Execution Strategy & Runbook

### A. Non-Destructive DDL Principle
All database schema changes in AURIVON follow the **Expand/Contract Pattern**:
1. **Never drop or rename an active column in a single migration.**
2. **Phase 1 (Expand):** Add the new column or table with safe defaults (`DEFAULT`).
3. **Phase 2 (Dual-Write):** Update application code to write to both old and new columns.
4. **Phase 3 (Backfill):** Run audited background batch migration for historical records.
5. **Phase 4 (Contract):** Drop legacy column in a subsequent release after verifying zero reads.

### B. Controlled Migration Runbook
1. Review migration SQL file against `supabase_migrations.schema_migrations`.
2. Execute dry-run schema validation on staging database.
3. Take automated pre-migration snapshot of production database.
4. Apply migration via direct connection:
   ```bash
   npx prisma migrate deploy
   ```
5. Verify migration ledger record:
   ```sql
   SELECT version FROM supabase_migrations.schema_migrations ORDER BY version DESC LIMIT 1;
   ```
6. Probe application health check `/api/health`.

---

## 4. Production Security Hardening & Privilege Model

1. **Table Privileges Revocation:**
   - Privileges `INSERT, UPDATE, DELETE, TRUNCATE` on sensitive tables (`audit_logs`, `orders`, `payments`, `profiles`, `shops`, `subscription_payments`) are strictly revoked from roles `anon` and `authenticated`.
   - All mutations execute strictly through security-definer server action transactions.
2. **Forced Row-Level Security:**
   - Every public table enforces `ALTER TABLE <table_name> FORCE ROW LEVEL SECURITY;`.
   - Table owners and superusers cannot accidentally bypass RLS during standard application connections.
3. **Triggered Immutability:**
   - `trg_audit_logs_no_update`: Blocks `UPDATE` and `DELETE` on `audit_logs`.
   - `trg_order_status_history_no_update`: Blocks `UPDATE` and `DELETE` on `order_status_history`.
   - `trg_prevent_client_shop_status_tampering`: Blocks unauthorized showroom self-verification.
