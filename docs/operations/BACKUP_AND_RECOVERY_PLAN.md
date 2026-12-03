# AURIVON — Backup, Disaster Recovery & Business Continuity Plan
**Document Version:** 1.0.0  
**Scope:** Module 14A — High-Value Asset Recovery & Continuity Architecture  
**Marketplace Brand:** AURIVON  

---

## 1. Business Continuity & Recovery Objectives

As an institutional marketplace handling high-value bullion, fine gemstone inventory, and audited order contracts, AURIVON enforces rigorous continuity targets:

| Metric | Target Window | Enforcement Mechanism |
| :--- | :--- | :--- |
| **Recovery Point Objective (RPO)** | **< 5 minutes** | Continuous Write-Ahead Log (WAL) archiving via Supabase / RDS PITR |
| **Recovery Time Objective (RTO)** | **< 15 minutes** | Multi-AZ automated failover to hot-standby replica |
| **Full Disaster Recovery RTO** | **< 60 minutes** | Cross-region S3 encrypted snapshot restoration |
| **Compliance Backup Retention** | **7 Years** | WORM (Write Once, Read Many) S3 Glacier Vault for audit logs and order ledgers |

---

## 2. Backup Architecture & Storage Tiers

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                       CONTINUOUS WAL STREAMING                              │
│   PostgreSQL Engine ──► Encrypted S3 Bucket (PITR: 30-Day Rolling Window)   │
└─────────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────────┐
│                       DAILY AUTOMATED FULL BACKUPS                          │
│   Daily Snapshot (02:00 IST) ──► AES-256 Encryption ──► Cross-Region S3     │
│   (Retention: 90 Days Daily, 12 Months Monthly, 7 Years Yearly)             │
└─────────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────────┐
│                       STORAGE BUCKET REPLICATION                            │
│   Product Media & KYC Vault ──► Asynchronous S3 Cross-Region Replication    │
│   (Primary: AWS Mumbai ap-south-1 ──► Secondary: AWS Hyderabad ap-south-2)  │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Restoration Runbook (Point-in-Time Recovery)

If a catastrophic operational anomaly or data corruption event occurs:

1. **Step 1: Declare Incident & Activate Maintenance Mode:**
   - Platform administrator toggles maintenance state in `platform_settings` table or edge proxy.
   - External customer traffic receives informative `503 Service Temporarily Unavailable` with maintenance banner.
2. **Step 2: Determine Target Restoration Timestamp ($T_{target}$):**
   - Inspect administrative audit logs and PostgreSQL transaction logs to identify the exact second prior to corruption.
3. **Step 3: Provision Target Database Instance from PITR:**
   - In Supabase / AWS RDS console, initiate Point-in-Time restore to $T_{target}$ into a new isolated database cluster (`aurivon-prod-restored`).
4. **Step 4: Execute Data Integrity Verification:**
   - Run verification queries against orders, inventory, and profile ledgers:
     ```sql
     -- Verify inventory balance parity
     SELECT shop_id, COUNT(*) FROM product_inventory WHERE quantity_on_hand < quantity_reserved GROUP BY shop_id;
     -- Must return 0 rows
     ```
5. **Step 5: Connection String Switch:**
   - Update `DATABASE_URL` and `DIRECT_URL` in production secret store to target the verified restored instance.
   - Redeploy application workers.
6. **Step 6: Deactivate Maintenance Mode:**
   - Verify health probe `/api/health` and restore public traffic.

---

## 4. Quarterly Disaster Recovery Drill

To guarantee that disaster recovery plans are proven rather than theoretical:
- A mandatory DR drill is scheduled once every 90 days.
- An automated staging restoration is executed using the latest production WAL archive.
- Verification test suite (`npx vitest run`) is executed against the restored instance to prove zero data corruption.
