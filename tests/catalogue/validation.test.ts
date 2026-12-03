import { describe, it, expect } from "vitest";
import {
  productCreateSchema,
  productUpdateSchema,
  productImageInputSchema,
} from "@/lib/catalogue/schemas";
import { parseCsvText, validateCatalogueImport } from "@/lib/catalogue/csv-import";

describe("Catalogue Module: Zod Validation & CSV Import Engine", () => {
  describe("1. Zod Product Schemas (Policy-Neutral Invariants)", () => {
    it("validates valid product create payload with defaults", () => {
      const input = {
        title: "22K Traditional Gold Bangles",
      };
      const result = productCreateSchema.safeParse(input);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.title).toBe("22K Traditional Gold Bangles");
        expect(result.data.status).toBe("draft");
        expect(result.data.availabilityStatus).toBe("available");
        expect(result.data.grossWeight).toBeUndefined();
        expect(result.data.attributes).toEqual({});
        expect(result.data.pricing).toEqual({});
      }
    });

    it("accepts valid grossWeight and netWeight when provided", () => {
      const input = {
        title: "Diamond Solitaire Ring",
        grossWeight: 4.525,
        netWeight: 4.21,
      };
      const result = productCreateSchema.safeParse(input);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.grossWeight).toBe(4.525);
        expect(result.data.netWeight).toBe(4.21);
      }
    });

    it("preserves policy neutrality: allows grossWeight to be omitted or null (non-weight items)", () => {
      const omittedWeight = { title: "Gift Card INR 5000" };
      const nullWeight = { title: "Titan Nebula Solid Gold Watch", grossWeight: null };

      expect(productCreateSchema.safeParse(omittedWeight).success).toBe(true);
      expect(productCreateSchema.safeParse(nullWeight).success).toBe(true);
    });

    it("rejects invalid titles (empty, whitespace-only, or under 2 chars)", () => {
      expect(productCreateSchema.safeParse({ title: "" }).success).toBe(false);
      expect(productCreateSchema.safeParse({ title: "   " }).success).toBe(false);
      expect(productCreateSchema.safeParse({ title: "A" }).success).toBe(false);
    });

    it("rejects negative or zero weights", () => {
      expect(productCreateSchema.safeParse({ title: "Bangle", grossWeight: -5 }).success).toBe(false);
      expect(productCreateSchema.safeParse({ title: "Bangle", grossWeight: 0 }).success).toBe(false);
      expect(productCreateSchema.safeParse({ title: "Bangle", netWeight: -2 }).success).toBe(false);
    });

    it("validates partial payload in productUpdateSchema", () => {
      const updatePayload = {
        description: "Updated craftsmanship description",
        status: "active" as const,
      };
      const result = productUpdateSchema.safeParse(updatePayload);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.title).toBeUndefined();
        expect(result.data.status).toBe("active");
        expect(result.data.description).toBe("Updated craftsmanship description");
      }
    });

    it("validates product image input schema", () => {
      const validImage = {
        storagePath: "shops/shop-123/products/prod-456/main.jpg",
        altText: "Front view of bridal necklace",
        isPrimary: true,
        sortOrder: 0,
      };
      const result = productImageInputSchema.safeParse(validImage);
      expect(result.success).toBe(true);

      const invalidImage = {
        storagePath: "",
      };
      expect(productImageInputSchema.safeParse(invalidImage).success).toBe(false);
    });
  });

  describe("2. CSV Parser Engine (parseCsvText)", () => {
    it("parses valid CSV rows with header row", () => {
      const csv = `Title,SKU,Gross Weight\nGold Ring,RNG-001,4.5\nDiamond Studs,STD-002,2.1`;
      const records = parseCsvText(csv);
      expect(records).toHaveLength(2);
      expect(records[0]).toEqual({
        title: "Gold Ring",
        sku: "RNG-001",
        grossWeight: "4.5",
      });
      expect(records[1]).toEqual({
        title: "Diamond Studs",
        sku: "STD-002",
        grossWeight: "2.1",
      });
    });

    it("normalizes diverse column header names", () => {
      const csv = `Product Name,Item Code,Gross Wt,Net Wt,Desc\nTemple Choker,TC-101,42.5,40.0,Handcrafted 22K`;
      const records = parseCsvText(csv);
      expect(records).toHaveLength(1);
      expect(records[0].title).toBe("Temple Choker");
      expect(records[0].sku).toBe("TC-101");
      expect(records[0].grossWeight).toBe("42.5");
      expect(records[0].netWeight).toBe("40.0");
      expect(records[0].description).toBe("Handcrafted 22K");
    });

    it("handles quotes with commas inside fields correctly", () => {
      const csv = `Title,Description\n"Mangalsutra, Traditional 22K","Intricate filigree, certified hallmarked"`;
      const records = parseCsvText(csv);
      expect(records).toHaveLength(1);
      expect(records[0].title).toBe("Mangalsutra, Traditional 22K");
      expect(records[0].description).toBe("Intricate filigree, certified hallmarked");
    });

    it("returns empty array for empty or single-header-line inputs", () => {
      expect(parseCsvText("")).toEqual([]);
      expect(parseCsvText("Title,SKU")).toEqual([]);
    });
  });

  describe("3. Bulk Catalogue Import Validation (validateCatalogueImport)", () => {
    it("successfully validates all valid rows and marks isAllValid true", () => {
      const csv = `Title,SKU,Gross Weight\nGold Chain 22K,CHN-01,12.5\nSilver Coin 999,COIN-02,50.0`;
      const preview = validateCatalogueImport(csv);

      expect(preview.totalRows).toBe(2);
      expect(preview.validCount).toBe(2);
      expect(preview.errorCount).toBe(0);
      expect(preview.isAllValid).toBe(true);
      expect(preview.stagedRecords).toHaveLength(2);
      expect(preview.stagedRecords[0].title).toBe("Gold Chain 22K");
      expect(preview.stagedRecords[0].grossWeight).toBe(12.5);
      expect(preview.stagedRecords[0].status).toBe("draft");
    });

    it("flags row-level errors for missing required title and invalid weight", () => {
      const csv = `Title,Gross Weight\n,15.2\nValid Pendant,-4.0\nValid Mangalsutra,22.0`;
      const preview = validateCatalogueImport(csv);

      expect(preview.totalRows).toBe(3);
      expect(preview.validCount).toBe(1);
      expect(preview.errorCount).toBe(2);
      expect(preview.isAllValid).toBe(false);

      // Row 2 is first data row (index 2 in 1-based sheet)
      const row2Error = preview.rowErrors.find((e) => e.rowIndex === 2);
      expect(row2Error).toBeDefined();
      expect(row2Error?.field).toBe("title");

      // Row 3 has negative weight
      const row3Error = preview.rowErrors.find((e) => e.rowIndex === 3);
      expect(row3Error).toBeDefined();
      expect(row3Error?.field).toBe("grossWeight");

      // Row 4 was valid
      expect(preview.stagedRecords[0].title).toBe("Valid Mangalsutra");
      expect(preview.stagedRecords[0].grossWeight).toBe(22.0);
    });

    it("accommodates non-weight items without validation errors", () => {
      const csv = `Title,SKU\nGold Gift Card 10K,GC-10K\nSilver Bullion Bar,BAR-100G`;
      const preview = validateCatalogueImport(csv);

      expect(preview.isAllValid).toBe(true);
      expect(preview.validCount).toBe(2);
      expect(preview.stagedRecords[0].grossWeight).toBeUndefined();
    });
  });
});

