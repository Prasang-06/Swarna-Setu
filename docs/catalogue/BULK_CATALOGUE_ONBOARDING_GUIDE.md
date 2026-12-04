# AURIVON — Bulk Catalogue Onboarding Guide

**Target Audience:** Jeweller Owners, Catalogue Managers, & Platform Onboarding Team  
**Scope:** Onboarding ~20 verified jewellery showrooms with hundreds or thousands of SKUs efficiently and safely without duplicating accounts or bypassing moderation/tenant boundaries.

---

## 1. Account & Storefront Separation Model

Before bulk-importing products, ensure the showroom is onboarded cleanly:

- **Authorised Seller Account (`Profile` + `ShopMembership`)**: Individual account credentials (personal email, phone, account status `active`, and showroom role `owner` / `manager` / `staff`). Never share one login across unrelated businesses.
- **Public Showroom Storefront (`Shop`)**: Displays public business identity (`displayName`, owner/authorised representative name, showroom address & locality, description, 1:1 logo, 5:2 showroom cover banner, operating hours, and branch locations).
- **Multi-Staff Support**: Store owners can invite authorised staff from **Seller Portal -> Team & Permissions** and delegate granular permissions (`catalogue.create`, `catalogue.update`, `catalogue.import`, `inventory.update`, `pricing.manage`, `orders.manage`).
- **Verification & Moderation**: Onboarding KYC and shop verification (`verificationStatus = verified`, `sellingStatus = active`) remain platform-governed and are never bypassed by bulk imports.

---

## 2. Step-by-Step Bulk Onboarding Workflow

Open **Seller Portal -> Bulk Import** (`effectiveSection === "bulk_import"`):

### Step 1: Prepare Spreadsheet (`.xlsx` or `.csv`)
- Download either:
  - **Excel Template (`.xlsx`)**: `/api/seller/bulk-import/template?format=xlsx`
  - **CSV Template (`.csv`)**: `/api/seller/bulk-import/template?format=csv`
- Fill out SKUs (`DJ001`, `DJ002`, ...), product titles, categories/subcategories, material & purity (only where applicable), pricing, opening stock, purchase mode, fulfilment options, customisation availability, and expected image filenames.

### Step 2: Prepare Product Photographs (`.zip` or Multi-File)
- Name photos consistently using either:
  - **SKU naming convention**: `DJ001_1.jpg`, `DJ001_2.jpg`, `DJ002_1.jpg` (sorted automatically by trailing number; `_1` becomes the primary card image).
  - **Explicit column reference**: List comma/semicolon-separated filenames in `Product Image Filenames` (`DJ001_1.jpg, DJ001_2.jpg`).
- Compress photos into a standard `.zip` archive (`.jpg`, `.jpeg`, `.png`, `.webp` only, max **5 MB** per image, max **60 MB** archive) or select multiple files directly.
- Security rules enforced on upload:
  - Path traversal (`../`), absolute paths, symbolic links, SVG/HTML files, and mismatched MIME/binary magic bytes are rejected cleanly.
  - Photos upload into tenant-scoped private storage (`/api/media/shops/{shopId}/products/{productId}/...`) — cross-shop attachment is blocked at both API and DB layers.

### Step 3: Validate & Preview Before Importing
Click **Validate & Preview Rows**:
- AURIVON scans all rows and matches against uploaded ZIP/selected image filenames locally and against existing showroom SKUs in PostgreSQL.
- The preview displays:
  - Total products detected
  - Valid products count
  - Error count, duplicate SKUs (case-insensitive within sheet & against showroom DB), missing required fields, and invalid price/weight rows
  - Matched photo counts & missing expected image warnings
- If any rows fail, click **Download Failed Rows** to export only invalid rows with per-row error explanations, correct them in Excel/CSV, and re-upload.

### Step 4: Confirm Batched Draft Import
- Keep **"Import all valid products as Drafts first for review before publishing"** enabled (recommended).
- Click **Confirm & Import Valid Products**.
- Rows are committed safely in **25-product atomic batches** (`executeBulkCatalogueImportBatchAction`), creating:
  - `Product` records with category/subcategory/product-type taxonomy links
  - Typed jewellery attributes (`ProductAttributeValue`)
  - `ProductPricingProfile` & initial `ProductPriceSnapshot` (`manual_fixed`, `dynamic_metal`, or `quote_only`)
  - `ProductInventory` & `InventoryMovement` (`initial_seed`) opening balances when `Stock Quantity` is provided
- Matched photos from the `.zip` archive / file picker upload immediately to `POST /api/seller/bulk-import/images` and attach in sorted order.

### Step 5: Review & Bulk Publish
- Inspect imported `draft` products (especially any flagged with missing photos) in **Seller Portal -> Catalogue**.
- Select verified drafts (or click **Bulk Publish Drafts** in the post-import summary) to publish in batches, subject to platform moderation (`requireModerationBeforePublish`) and publication gates (`requireImageForPublish`, `requireCategoryForPublish`, verified/active showroom status).
