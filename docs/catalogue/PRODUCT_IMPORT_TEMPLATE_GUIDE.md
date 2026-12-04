# AURIVON — Product Import Template Guide

**Endpoints:**  
- Excel Template: `GET /api/seller/bulk-import/template?format=xlsx`  
- CSV Template: `GET /api/seller/bulk-import/template?format=csv`  

Supported upload formats: `.xlsx` (OOXML Excel workbook) and UTF-8 `.csv`.

---

## 1. Recognized Columns & Accepted Aliases

| Template Column | Recognized Header Aliases | Required? | Rules & Accepted Values |
| :--- | :--- | :--- | :--- |
| **SKU** | `sku`, `Product ID`, `itemCode`, `productCode` | Strongly Recommended | 2–64 chars (`A-Z`, `0-9`, `.`, `_`, `/`, `-`). Must start with letter/digit; normalized uppercase; unique per showroom (case-insensitive). Required for automatic ZIP photo matching (`DJ001_1.jpg`). |
| **Product Name** | `title`, `Product Name`, `name`, `itemName` | **Yes** | 2–200 characters. |
| **Category** | `category`, `categorySlug`, `categoryName`, `categoryId` | Recommended | Active category slug, name, or UUID (e.g. `rings`, `necklaces`, `earrings`). |
| **Subcategory** | `subcategory`, `subcategorySlug`, `productType` | Optional | Active child subcategory/product-type slug or name (e.g. `solitaire-ring`, `bridal-sets`). Resolves to most specific active taxonomy node. |
| **Jewellery Material** | `metalType`, `metal`, `Jewellery Material`, `material` | Recommended | e.g. `Gold`, `Silver`, `Diamond`, `Platinum`, `Artificial Brass`, `Fashion / Imitation`. |
| **Purity / Karat** | `purity`, `Purity / Karat`, `karat`, `kt` | Conditional | Required **only** when `Pricing Mode = dynamic_metal` (e.g. `22K`, `18K`, `916`, `925`). **Not required** for artificial, brass, or fashion jewellery. |
| **Gross Weight** | `grossWeight`, `grossWt`, `weight`, `weightG` | Conditional | Positive decimal in grams (`> 0`). Required (`Gross Weight` or `Net Weight`) for `dynamic_metal` bullion items; optional for artificial/fashion jewellery. |
| **Net Weight** | `netWeight`, `netWt`, `netWeightG` | Conditional | Positive decimal in grams (`> 0`). Must satisfy `Net Weight <= Gross Weight`. |
| **Stone Type** | `stoneType`, `stone` | Optional | e.g. `Diamond`, `Kundan`, `Kempu`, `Pearl`, `CZ`. |
| **Description** | `description`, `desc`, `productDescription` | Optional | Up to 5,000 characters. |
| **Price** | `price`, `sellingPrice`, `fixedPrice`, `unitPrice` | Conditional | Positive number `> 0` (INR). Required when `Pricing Mode = manual_fixed` or when `Purchase Mode` allows direct checkout (`DIRECT_PURCHASE` / `both`) without `dynamic_metal`. Currency symbols/commas (`₹`, `,`) are normalized cleanly; `<= 0` or non-numeric values fail validation. |
| **Pricing Mode** | `pricingMode`, `priceMode` | Optional | `manual_fixed` (`fixed`), `dynamic_metal` (`dynamic`), or `quote_only` (`quote`). Defaults to `manual_fixed` if positive Price is given, else `quote_only` if `QUOTATION_REQUIRED`. |
| **Stock Quantity** | `stockQuantity`, `stockQty`, `quantity`, `openingStock` | Optional | Whole integer `0..100000`. Creates initial `ProductInventory` + `InventoryMovement` (`initial_seed`) when `stockMode = standard`. Quantities of `0` set availability to `out_of_stock`. |
| **Availability** | `availabilityStatus`, `availability` | Optional | `available`, `in_stock`, `low_stock`, `made_to_order`, `custom_order`, `on_enquiry`, `out_of_stock`, `unavailable`, `reserved`. Defaults to `available`. |
| **Purchase Mode** | `purchaseMode`, `buyingMode`, `checkoutMode` | Optional | `DIRECT_PURCHASE` (`direct_buy`), `QUOTATION_REQUIRED` (`quote_only`), or `both`. Leave blank for material/stock defaults. |
| **Fulfilment Options** | `fulfilmentOptions`, `fulfilment`, `deliveryOptions` | Optional | `collect_only` (Shop & Collect), `deliver_only` (Shop & Deliver), or `both`. Defaults to `collect_only`. Delivery only activates publicly if showroom delivery settings are configured & enabled. |
| **Customisation Availability** | `customisationAvailable`, `customisationAvailability` | Optional | `Yes` / `No` (`true` / `false`). |
| **Product Image Filenames** | `imageFilenames`, `Product Image Filenames`, `images` | Optional | Comma/semicolon/pipe separated filenames (`DJ001_1.jpg, DJ001_2.jpg`). Unlisted SKU-named photos (`DJ001_1.jpg`) also match automatically by SKU prefix. |
| **Status** | `status`, `listingStatus` | Optional | `draft`, `pending_review`, `active`, `inactive`. Recommended: `draft` (and keep draft safety checkbox enabled). |

---

## 2. Category-Appropriate Validation Examples

1. **Artificial / Fashion Jewellery (Direct Buy, no purity/weight needed):**
   - `SKU=DJ001`, `Product Name=Royal Kundan Artificial Ring`, `Category=rings`, `Jewellery Material=Artificial Brass`, `Price=1499`, `Pricing Mode=manual_fixed`, `Stock Quantity=25`, `Purchase Mode=DIRECT_PURCHASE`
   - Leaves `Purity`, `Gross Weight`, and `Net Weight` empty -> **Valid**.
2. **Gold Ring Configured for Both Direct Buy & Quotation (`both`):**
   - `SKU=DJ002`, `Product Name=Classic 22K Gold Solitaire Ring`, `Category=rings`, `Jewellery Material=Gold`, `Purity=22K`, `Gross Weight=6.4`, `Net Weight=6.1`, `Pricing Mode=dynamic_metal`, `Stock Quantity=4`, `Purchase Mode=both`, `Customisation Availability=Yes`
3. **Custom Gold Bridal Necklace (Quotation Required):**
   - `SKU=DJ003`, `Product Name=Custom Bridal Temple Necklace`, `Category=necklaces`, `Jewellery Material=Gold`, `Purity=22K`, `Gross Weight=48`, `Net Weight=44.5`, `Pricing Mode=quote_only`, `Availability=made_to_order`, `Purchase Mode=QUOTATION_REQUIRED`, `Customisation Availability=Yes`
