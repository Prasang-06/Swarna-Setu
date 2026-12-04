import "server-only";
import {
  normalizeSpreadsheetMatrix,
  validateCatalogueImport,
  validateParsedCatalogueRecords,
  type CatalogueImportOptions,
  type ImportPreviewResult,
} from "./csv-import";
import { parseXlsxBufferToRows } from "./zip-archive";

/**
 * Server-side spreadsheet parser accepting either raw CSV text or an `.xlsx` buffer.
 * Keeps `node:zlib` decompression strictly out of client Webpack/Turbopack bundles.
 */
export function validateCatalogueSpreadsheet(
  input: { csvText?: string; xlsxBytes?: Uint8Array },
  options: CatalogueImportOptions = {}
): ImportPreviewResult {
  if (input.xlsxBytes) {
    const matrix = parseXlsxBufferToRows(input.xlsxBytes);
    const records = normalizeSpreadsheetMatrix(matrix);
    return validateParsedCatalogueRecords(records, options);
  }
  return validateCatalogueImport(input.csvText || "", options);
}
