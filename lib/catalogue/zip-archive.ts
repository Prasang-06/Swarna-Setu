import { inflateRawSync } from "node:zlib";

export interface ZipExtractOptions {
  maxArchiveBytes?: number;
  maxEntries?: number;
  maxEntryBytes?: number;
  maxTotalUncompressedBytes?: number;
}

export interface ExtractedZipEntry {
  path: string;
  basename: string;
  bytes: Uint8Array;
}

const DEFAULT_ZIP_OPTIONS: Required<ZipExtractOptions> = {
  maxArchiveBytes: 60 * 1024 * 1024, // 60 MB archive upload limit
  maxEntries: 1500,
  maxEntryBytes: 5 * 1024 * 1024, // 5 MB per entry
  maxTotalUncompressedBytes: 120 * 1024 * 1024, // 120 MB uncompressed bomb guard
};

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function sanitizeZipEntryPath(rawPath: string): {
  valid: boolean;
  skip?: boolean;
  cleanPath?: string;
  basename?: string;
  reason?: string;
} {
  if (!rawPath || typeof rawPath !== "string") {
    return { valid: false, reason: "Empty ZIP entry path." };
  }
  if (/[\u0000-\u001F\u007F]/.test(rawPath)) {
    return { valid: false, reason: `ZIP entry '${rawPath}' contains disallowed control characters.` };
  }

  const normalized = rawPath.replace(/\\/g, "/").trim();
  if (!normalized || normalized.endsWith("/")) {
    return { valid: true, skip: true };
  }
  if (normalized.startsWith("/") || /^[A-Za-z]:/.test(normalized)) {
    return { valid: false, reason: `Absolute path '${rawPath}' is not allowed inside ZIP archive.` };
  }

  const segments = normalized.split("/").filter(Boolean);
  if (segments.some((seg) => seg === "." || seg === "..")) {
    return { valid: false, reason: `Path traversal segment detected in ZIP entry '${rawPath}'.` };
  }

  const cleanPath = segments.join("/");
  const basename = segments[segments.length - 1] ?? "";

  if (
    segments[0] === "__MACOSX" ||
    basename.startsWith("._") ||
    basename === ".DS_Store" ||
    basename.toLowerCase() === "thumbs.db"
  ) {
    return { valid: true, skip: true };
  }

  return { valid: true, cleanPath, basename };
}

function readU16LE(buf: Uint8Array, offset: number): number {
  return buf[offset] | (buf[offset + 1] << 8);
}

function readU32LE(buf: Uint8Array, offset: number): number {
  return (
    (buf[offset] |
      (buf[offset + 1] << 8) |
      (buf[offset + 2] << 16) |
      (buf[offset + 3] << 24)) >>>
    0
  );
}

/**
 * Parses a standard PKZIP archive safely in memory with strict traversal, entry-count,
 * CRC32, and decompression-ratio bounds (anti-zip-bomb protection).
 */
export function extractZipArchiveEntries(
  archiveBytes: Uint8Array,
  options: ZipExtractOptions = {}
): ExtractedZipEntry[] {
  const opts = { ...DEFAULT_ZIP_OPTIONS, ...options };

  if (!(archiveBytes instanceof Uint8Array) || archiveBytes.byteLength < 22) {
    throw new Error("Uploaded file is not a valid ZIP archive.");
  }
  if (archiveBytes.byteLength > opts.maxArchiveBytes) {
    throw new Error(
      `ZIP archive exceeds maximum upload limit of ${Math.round(opts.maxArchiveBytes / (1024 * 1024))} MB.`
    );
  }

  // Locate End of Central Directory (0x06054b50) searching backwards from end (max 64KB comment)
  const minEocdOffset = Math.max(0, archiveBytes.length - 65557);
  let eocdOffset = -1;
  for (let i = archiveBytes.length - 22; i >= minEocdOffset; i--) {
    if (
      archiveBytes[i] === 0x50 &&
      archiveBytes[i + 1] === 0x4b &&
      archiveBytes[i + 2] === 0x05 &&
      archiveBytes[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset < 0) {
    throw new Error("Invalid ZIP archive: End of Central Directory record not found.");
  }

  const totalEntries = readU16LE(archiveBytes, eocdOffset + 10);
  const centralDirSize = readU32LE(archiveBytes, eocdOffset + 12);
  const centralDirOffset = readU32LE(archiveBytes, eocdOffset + 16);

  if (totalEntries === 0xffff || centralDirOffset === 0xffffffff) {
    throw new Error("ZIP64 archives are not supported. Use standard ZIP format.");
  }
  if (totalEntries > opts.maxEntries) {
    throw new Error(`ZIP archive contains ${totalEntries} entries, exceeding the maximum of ${opts.maxEntries}.`);
  }
  if (centralDirOffset + centralDirSize > archiveBytes.length) {
    throw new Error("Corrupted ZIP central directory bounds.");
  }

  const decoder = new TextDecoder("utf-8", { fatal: false });
  const results: ExtractedZipEntry[] = [];
  let totalUncompressed = 0;
  let ptr = centralDirOffset;

  for (let idx = 0; idx < totalEntries; idx++) {
    if (ptr + 46 > archiveBytes.length || readU32LE(archiveBytes, ptr) !== 0x02014b50) {
      throw new Error("Corrupted ZIP central directory header.");
    }

    const flags = readU16LE(archiveBytes, ptr + 8);
    const method = readU16LE(archiveBytes, ptr + 10);
    const expectedCrc = readU32LE(archiveBytes, ptr + 16);
    const compressedSize = readU32LE(archiveBytes, ptr + 20);
    const uncompressedSize = readU32LE(archiveBytes, ptr + 24);
    const nameLen = readU16LE(archiveBytes, ptr + 28);
    const extraLen = readU16LE(archiveBytes, ptr + 30);
    const commentLen = readU16LE(archiveBytes, ptr + 32);
    const externalAttrs = readU32LE(archiveBytes, ptr + 38);
    const localHeaderOffset = readU32LE(archiveBytes, ptr + 42);

    const nameStart = ptr + 46;
    const rawName = decoder.decode(archiveBytes.subarray(nameStart, nameStart + nameLen));
    ptr = nameStart + nameLen + extraLen + commentLen;

    // Bit 0: encrypted entry unsupported
    if ((flags & 0x0001) !== 0) {
      throw new Error(`Password-protected ZIP entry '${rawName}' is not supported.`);
    }

    // Reject UNIX symlinks (0120000 in upper 16 bits of external attributes)
    const unixMode = (externalAttrs >>> 16) & 0xf000;
    if (unixMode === 0xa000) {
      throw new Error(`Symbolic link entry '${rawName}' is not allowed inside ZIP archive.`);
    }

    const pathCheck = sanitizeZipEntryPath(rawName);
    if (!pathCheck.valid) {
      throw new Error(pathCheck.reason || `Unsafe ZIP entry path '${rawName}'.`);
    }
    if (pathCheck.skip || !pathCheck.cleanPath || !pathCheck.basename) {
      continue;
    }

    if (uncompressedSize > opts.maxEntryBytes) {
      throw new Error(
        `Entry '${pathCheck.cleanPath}' (${(uncompressedSize / (1024 * 1024)).toFixed(2)} MB) exceeds max entry size.`
      );
    }

    totalUncompressed += uncompressedSize;
    if (totalUncompressed > opts.maxTotalUncompressedBytes) {
      throw new Error("ZIP archive uncompressed contents exceed safe extraction limit.");
    }

    if (
      localHeaderOffset + 30 > archiveBytes.length ||
      readU32LE(archiveBytes, localHeaderOffset) !== 0x04034b50
    ) {
      throw new Error(`Corrupted local header for ZIP entry '${pathCheck.cleanPath}'.`);
    }

    const localNameLen = readU16LE(archiveBytes, localHeaderOffset + 26);
    const localExtraLen = readU16LE(archiveBytes, localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;

    if (dataEnd > archiveBytes.length) {
      throw new Error(`Corrupted compressed byte range for ZIP entry '${pathCheck.cleanPath}'.`);
    }

    const compressedSlice = archiveBytes.subarray(dataStart, dataEnd);
    let extractedBytes: Uint8Array;

    if (method === 0) {
      extractedBytes = new Uint8Array(compressedSlice);
    } else if (method === 8) {
      const inflated = inflateRawSync(Buffer.from(compressedSlice), {
        maxOutputLength: opts.maxEntryBytes,
      });
      extractedBytes = new Uint8Array(inflated.buffer, inflated.byteOffset, inflated.byteLength);
    } else {
      throw new Error(`Unsupported ZIP compression method (${method}) for '${pathCheck.cleanPath}'.`);
    }

    if (extractedBytes.length !== uncompressedSize || computeCrc32(extractedBytes) !== expectedCrc) {
      throw new Error(`Integrity check (CRC32) failed for ZIP entry '${pathCheck.cleanPath}'.`);
    }

    results.push({
      path: pathCheck.cleanPath,
      basename: pathCheck.basename,
      bytes: extractedBytes,
    });
  }

  return results;
}

// =============================================================================
// Minimal OOXML (.xlsx) Reader & Generator (Zero External Dependencies)
// =============================================================================

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&");
}

function escapeXmlText(val: string): string {
  return val
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function columnLettersToIndex(letters: string): number {
  let index = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i++) {
    index = index * 26 + (upper.charCodeAt(i) - 64);
  }
  return Math.max(0, index - 1);
}

function indexToColumnLetters(idx: number): string {
  let n = idx + 1;
  let s = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function parseSharedStringsXml(xml: string): string[] {
  const strings: string[] = [];
  const siMatches = xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g);
  for (const m of siMatches) {
    const inner = m[1];
    const textParts: string[] = [];
    for (const tMatch of inner.matchAll(/<t(?:\s+[^>]*)?>([\s\S]*?)<\/t>/g)) {
      textParts.push(decodeXmlEntities(tMatch[1]));
    }
    strings.push(textParts.join(""));
  }
  return strings;
}

function extractXmlTagText(xml: string, tag: string): string {
  const match = xml.match(new RegExp(`<${tag}(?:\\s+[^>]*)?>([\\s\\S]*?)<\\/${tag}>`));
  return match ? decodeXmlEntities(match[1]) : "";
}

function extractXmlAttr(tagText: string, attrName: string): string | null {
  const match = tagText.match(new RegExp(`\\b${attrName}\\s*=\\s*"([^"]*)"`));
  return match ? match[1] : null;
}

/**
 * Parses the first worksheet of an OOXML `.xlsx` buffer into a 2D array of string cell values.
 */
export function parseXlsxBufferToRows(xlsxBytes: Uint8Array): string[][] {
  const entries = extractZipArchiveEntries(xlsxBytes, {
    maxArchiveBytes: 15 * 1024 * 1024,
    maxEntries: 200,
    maxEntryBytes: 10 * 1024 * 1024,
    maxTotalUncompressedBytes: 30 * 1024 * 1024,
  });

  const decoder = new TextDecoder("utf-8");
  const entryMap = new Map(entries.map((e) => [e.path.toLowerCase(), e.bytes]));

  const sharedBytes = entryMap.get("xl/sharedstrings.xml");
  const sharedStrings = sharedBytes ? parseSharedStringsXml(decoder.decode(sharedBytes)) : [];

  // Prefer sheet1.xml or first matching xl/worksheets/sheet*.xml
  let sheetBytes = entryMap.get("xl/worksheets/sheet1.xml");
  if (!sheetBytes) {
    const firstSheetKey = Array.from(entryMap.keys())
      .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k))
      .sort()[0];
    if (firstSheetKey) {
      sheetBytes = entryMap.get(firstSheetKey);
    }
  }

  if (!sheetBytes) {
    throw new Error("Invalid XLSX workbook: No worksheet XML found.");
  }

  const sheetXml = decoder.decode(sheetBytes);
  const rows: string[][] = [];

  for (const rowMatch of sheetXml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const rowXml = rowMatch[1];
    const rowCells: string[] = [];
    let fallbackCol = 0;

    for (const cellMatch of rowXml.matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
      const attrs = cellMatch[1];
      const body = cellMatch[2];
      const refAttr = extractXmlAttr(attrs, "r");
      const typeAttr = extractXmlAttr(attrs, "t") || "n";

      let colIdx = fallbackCol;
      if (refAttr) {
        const colLetters = refAttr.match(/^[A-Za-z]+/)?.[0];
        if (colLetters) {
          colIdx = columnLettersToIndex(colLetters);
        }
      }
      fallbackCol = colIdx + 1;

      while (rowCells.length <= colIdx) {
        rowCells.push("");
      }

      let cellValue = "";
      if (typeAttr === "s") {
        const idxStr = extractXmlTagText(body, "v").trim();
        const sIdx = parseInt(idxStr, 10);
        cellValue = Number.isInteger(sIdx) && sharedStrings[sIdx] !== undefined ? sharedStrings[sIdx] : "";
      } else if (typeAttr === "inlineStr") {
        const parts: string[] = [];
        for (const tMatch of body.matchAll(/<t(?:\s+[^>]*)?>([\s\S]*?)<\/t>/g)) {
          parts.push(decodeXmlEntities(tMatch[1]));
        }
        cellValue = parts.join("");
      } else if (typeAttr === "b") {
        const bVal = extractXmlTagText(body, "v").trim();
        cellValue = bVal === "1" ? "true" : "false";
      } else {
        cellValue = extractXmlTagText(body, "v");
      }

      rowCells[colIdx] = cellValue.trim();
    }

    if (rowCells.some((c) => c.length > 0)) {
      rows.push(rowCells);
    }
  }

  return rows;
}

/**
 * Generates a valid, Excel-compatible minimal `.xlsx` workbook buffer using uncompressed PKZIP entries.
 */
export function buildXlsxWorkbookBuffer(
  sheetName: string,
  headers: string[],
  dataRows: Array<Array<string | number | boolean | null | undefined>>
): Uint8Array {
  const safeSheet = escapeXmlText(sheetName.slice(0, 31) || "Catalogue");
  const allRows = [headers, ...dataRows];

  const rowsXml = allRows
    .map((row, rIdx) => {
      const rNum = rIdx + 1;
      const cellsXml = row
        .map((cell, cIdx) => {
          if (cell === null || cell === undefined || cell === "") return "";
          const ref = `${indexToColumnLetters(cIdx)}${rNum}`;
          if (typeof cell === "number" && Number.isFinite(cell)) {
            return `<c r="${ref}" t="n"><v>${cell}</v></c>`;
          }
          const strVal = escapeXmlText(String(cell));
          return `<c r="${ref}" t="inlineStr"><is><t>${strVal}</t></is></c>`;
        })
        .filter(Boolean)
        .join("");
      return `<row r="${rNum}">${cellsXml}</row>`;
    })
    .join("");

  const files: Array<{ name: string; content: string }> = [
    {
      name: "[Content_Types].xml",
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
        "</Types>",
    },
    {
      name: "_rels/.rels",
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        "</Relationships>",
    },
    {
      name: "xl/workbook.xml",
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        `<sheets><sheet name="${safeSheet}" sheetId="1" r:id="rId1"/></sheets>` +
        "</workbook>",
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
        "</Relationships>",
    },
    {
      name: "xl/worksheets/sheet1.xml",
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        `<sheetData>${rowsXml}</sheetData>` +
        "</worksheet>",
    },
  ];

  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const f of files) {
    const nameBytes = encoder.encode(f.name);
    const dataBytes = encoder.encode(f.content);
    const crc = computeCrc32(dataBytes);

    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);

    localParts.push(local, dataBytes);
    centralParts.push(central);
    offset += local.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((acc, p) => acc + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const out = new Uint8Array(offset + centralSize + eocd.length);
  let cursor = 0;
  for (const part of localParts) {
    out.set(part, cursor);
    cursor += part.length;
  }
  for (const part of centralParts) {
    out.set(part, cursor);
    cursor += part.length;
  }
  out.set(eocd, cursor);
  return out;
}
