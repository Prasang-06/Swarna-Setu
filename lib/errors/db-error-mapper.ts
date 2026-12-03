import { Prisma } from "@prisma/client";
import { AppError, ConflictError, DatabaseError, NotFoundError, ValidationError } from "./app-error";
import { normalizeSupabaseConfigError } from "@/lib/supabase/config";

/**
 * Maps Prisma and database exceptions into safe, standardized AppErrors.
 * Prevents raw SQL, constraint identifiers, or internal connection strings
 * from leaking to client responses.
 */
export function mapDatabaseError(error: unknown): AppError {
  if (error instanceof AppError) {
    return error;
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    switch (error.code) {
      case "P2002": {
        const rawTarget = Array.isArray(error.meta?.target)
          ? error.meta.target.join(", ")
          : (error.meta?.target as string) || "field";
        if (
          rawTarget.includes("uq_products_shop_normalized_sku") ||
          rawTarget.toLowerCase().includes("sku")
        ) {
          return new ConflictError(
            "Another product in this showroom already uses that SKU.",
            [{ field: "sku", code: "DUPLICATE_SKU", message: "SKU must be unique per showroom." }]
          );
        }
        return new ValidationError(`A record with this ${rawTarget} already exists.`, [
          { field: String(rawTarget), code: "UNIQUE_CONSTRAINT_VIOLATION", message: `Duplicate value for ${rawTarget}` },
        ]);
      }
      case "P2003": {
        const fieldName = (error.meta?.field_name as string) || "foreign key";
        return new ValidationError(`Referenced entity does not exist (${fieldName}).`, [
          { field: fieldName, code: "FOREIGN_KEY_VIOLATION", message: "Invalid relation reference" },
        ]);
      }
      case "P2010": {
        const msg = String(error.meta?.message ?? error.message ?? "");
        if (/uq_products_shop_normalized_sku/i.test(msg)) {
          return new ConflictError(
            "Another product in this showroom already uses that SKU.",
            [{ field: "sku", code: "DUPLICATE_SKU", message: "SKU must be unique per showroom." }]
          );
        }
        if (/chk_products_net_lte_gross/i.test(msg)) {
          return new ValidationError("Net weight cannot exceed gross weight.", [
            { field: "netWeight", code: "INVALID_WEIGHT_RELATION", message: "Net weight must be <= gross weight." },
          ]);
        }
        if (/chk_product_inventory_reserved_lte_on_hand|quantity_on_hand|quantity_reserved/i.test(msg)) {
          return new ConflictError("Stock reservation or quantity boundary constraint failed.", [
            { field: "quantity", code: "INVALID_STOCK_BOUNDARY", message: "Stock quantities cannot go negative or be over-reserved." },
          ]);
        }
        return new DatabaseError("Database query constraint failed. Please review your inputs.");
      }
      case "P2025": {
        return new NotFoundError("Requested record");
      }
      default: {
        return new DatabaseError(`Database operation failed (Code: ${error.code}).`);
      }
    }
  }

  if (error instanceof Prisma.PrismaClientValidationError) {
    return new ValidationError("Database query validation failed. Please check submitted parameters.");
  }

  const configMsg = normalizeSupabaseConfigError(error);
  if (configMsg) {
    return new AppError(configMsg, "AUTH_NOT_CONFIGURED", 503);
  }

  const rawMessage = error instanceof Error ? error.message : "Unknown error";
  return new DatabaseError(`Unexpected database failure: ${rawMessage}`);
}

