import { NextRequest, NextResponse } from "next/server";
import {
  CATALOGUE_IMPORT_TEMPLATE_HEADERS,
  CATALOGUE_IMPORT_TEMPLATE_SAMPLE_ROWS,
} from "@/lib/catalogue/csv-import";
import { buildXlsxWorkbookBuffer } from "@/lib/catalogue/zip-archive";

function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const formulaSafe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${formulaSafe.replace(/"/g, '""')}"`;
}

export async function GET(req: NextRequest) {
  const format = (req.nextUrl.searchParams.get("format") || "xlsx").toLowerCase();

  if (format === "csv") {
    const csvLines = [
      CATALOGUE_IMPORT_TEMPLATE_HEADERS.map(escapeCsvCell).join(","),
      ...CATALOGUE_IMPORT_TEMPLATE_SAMPLE_ROWS.map((r) => r.map(escapeCsvCell).join(",")),
    ];
    return new NextResponse(csvLines.join("\n"), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="aurivon_catalogue_import_template.csv"',
        "Cache-Control": "no-store",
      },
    });
  }

  const xlsxBytes = buildXlsxWorkbookBuffer(
    "AURIVON_Catalogue",
    [...CATALOGUE_IMPORT_TEMPLATE_HEADERS],
    CATALOGUE_IMPORT_TEMPLATE_SAMPLE_ROWS
  );

  return new NextResponse(Buffer.from(xlsxBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="aurivon_catalogue_import_template.xlsx"',
      "Cache-Control": "no-store",
    },
  });
}
