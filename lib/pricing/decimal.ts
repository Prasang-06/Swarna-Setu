/**
 * Arbitrary-precision decimal arithmetic powered by ES BigInt fixed-point representation.
 * Eliminates IEEE-754 floating-point drift across weights, bullion rates, making charges,
 * wastage, GST taxes, and quotation totals.
 */

export interface ExactDecimal {
  readonly coeff: bigint;
  readonly scale: number;
}

export type DecimalInput = string | number | ExactDecimal | { toString(): string };

const ZERO_BIG = BigInt(0);
const ONE_BIG = BigInt(1);
const TWO_BIG = BigInt(2);
const NEG_ONE_BIG = BigInt(-1);
const HUNDRED_BIG = BigInt(100);

function pow10(exp: number): bigint {
  if (exp <= 0) return ONE_BIG;
  return BigInt("1" + "0".repeat(exp));
}

function isExactDecimal(val: unknown): val is ExactDecimal {
  return (
    typeof val === "object" &&
    val !== null &&
    "coeff" in val &&
    "scale" in val &&
    typeof (val as ExactDecimal).coeff === "bigint" &&
    typeof (val as ExactDecimal).scale === "number"
  );
}

/**
 * Parses string, number, or Prisma.Decimal-like object into ExactDecimal.
 * Fails strictly on NaN, Infinity, or malformed numeric strings.
 */
export function parseDecimal(input: DecimalInput): ExactDecimal {
  if (isExactDecimal(input)) {
    return input;
  }

  if (typeof input === "number") {
    if (!Number.isFinite(input)) {
      throw new Error(`Invalid finite decimal number: ${String(input)}`);
    }
  }

  const raw =
    typeof input === "string"
      ? input.trim()
      : input !== null && input !== undefined
        ? input.toString().trim()
        : "";

  if (!raw) {
    throw new Error("Empty decimal input cannot be parsed.");
  }

  // Handle standard decimals and optional scientific notation (e.g., "1.25e-4")
  const match = raw.match(/^([+-])?(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/);
  if (!match) {
    throw new Error(`Invalid decimal format: "${raw}"`);
  }

  const sign = match[1] === "-" ? NEG_ONE_BIG : ONE_BIG;
  const intPart = match[2] ?? "";
  const fracPart = match[3] ?? match[4] ?? "";
  const expPart = match[5] ? parseInt(match[5], 10) : 0;

  const digits = `${intPart}${fracPart}`;
  let scale = fracPart.length - expPart;
  let coeff = BigInt(digits) * sign;

  if (scale < 0) {
    coeff = coeff * pow10(-scale);
    scale = 0;
  }

  return { coeff, scale };
}

export function tryParseDecimal(input: DecimalInput | null | undefined): ExactDecimal | null {
  if (input === null || input === undefined) return null;
  if (typeof input === "string" && input.trim() === "") return null;
  try {
    return parseDecimal(input);
  } catch {
    return null;
  }
}

export const ZERO_DEC: ExactDecimal = { coeff: ZERO_BIG, scale: 0 };
export const HUNDRED_DEC: ExactDecimal = { coeff: HUNDRED_BIG, scale: 0 };

function align(a: ExactDecimal, b: ExactDecimal): [bigint, bigint, number] {
  const maxScale = Math.max(a.scale, b.scale);
  const aCoeff = a.coeff * pow10(maxScale - a.scale);
  const bCoeff = b.coeff * pow10(maxScale - b.scale);
  return [aCoeff, bCoeff, maxScale];
}

export function addDec(a: DecimalInput, b: DecimalInput): ExactDecimal {
  const da = parseDecimal(a);
  const db = parseDecimal(b);
  const [ac, bc, scale] = align(da, db);
  return { coeff: ac + bc, scale };
}

export function subDec(a: DecimalInput, b: DecimalInput): ExactDecimal {
  const da = parseDecimal(a);
  const db = parseDecimal(b);
  const [ac, bc, scale] = align(da, db);
  return { coeff: ac - bc, scale };
}

export function mulDec(a: DecimalInput, b: DecimalInput): ExactDecimal {
  const da = parseDecimal(a);
  const db = parseDecimal(b);
  return {
    coeff: da.coeff * db.coeff,
    scale: da.scale + db.scale,
  };
}

/**
 * Exact division with symmetric HALF_UP commercial rounding at targetScale decimal places.
 */
export function divDec(a: DecimalInput, b: DecimalInput, targetScale: number = 6): ExactDecimal {
  const da = parseDecimal(a);
  const db = parseDecimal(b);
  if (db.coeff === ZERO_BIG) {
    throw new Error("Division by zero in decimal calculation.");
  }

  const num = da.coeff * pow10(targetScale + db.scale);
  const den = db.coeff * pow10(da.scale);

  const isNegative = (num < ZERO_BIG) !== (den < ZERO_BIG);
  const absNum = num < ZERO_BIG ? -num : num;
  const absDen = den < ZERO_BIG ? -den : den;

  let q = absNum / absDen;
  const rem = absNum % absDen;
  if (rem * TWO_BIG >= absDen) {
    q += ONE_BIG;
  }

  return {
    coeff: isNegative && q !== ZERO_BIG ? -q : q,
    scale: targetScale,
  };
}

/**
 * Symmetric HALF_UP rounding (0.005 -> 0.01, -0.005 -> -0.01).
 */
export function roundHalfUp(input: DecimalInput, decimals: number = 2): ExactDecimal {
  const d = parseDecimal(input);
  if (d.scale === decimals) return d;
  if (d.scale < decimals) {
    return {
      coeff: d.coeff * pow10(decimals - d.scale),
      scale: decimals,
    };
  }

  const drop = d.scale - decimals;
  const factor = pow10(drop);
  const isNeg = d.coeff < ZERO_BIG;
  const absCoeff = isNeg ? -d.coeff : d.coeff;

  let q = absCoeff / factor;
  const rem = absCoeff % factor;
  if (rem * TWO_BIG >= factor) {
    q += ONE_BIG;
  }

  return {
    coeff: isNeg && q !== ZERO_BIG ? -q : q,
    scale: decimals,
  };
}

export function pctOf(base: DecimalInput, percent: DecimalInput, roundDecimals?: number): ExactDecimal {
  const raw = divDec(mulDec(base, percent), HUNDRED_DEC, Math.max(6, (roundDecimals ?? 4) + 4));
  return roundDecimals !== undefined ? roundHalfUp(raw, roundDecimals) : raw;
}

export function cmpDec(a: DecimalInput, b: DecimalInput): -1 | 0 | 1 {
  const [ac, bc] = align(parseDecimal(a), parseDecimal(b));
  if (ac < bc) return -1;
  if (ac > bc) return 1;
  return 0;
}

export function maxDec(a: DecimalInput, b: DecimalInput): ExactDecimal {
  const da = parseDecimal(a);
  const db = parseDecimal(b);
  return cmpDec(da, db) >= 0 ? da : db;
}

export function minDec(a: DecimalInput, b: DecimalInput): ExactDecimal {
  const da = parseDecimal(a);
  const db = parseDecimal(b);
  return cmpDec(da, db) <= 0 ? da : db;
}

export function absDec(a: DecimalInput): ExactDecimal {
  const da = parseDecimal(a);
  return da.coeff < ZERO_BIG ? { coeff: -da.coeff, scale: da.scale } : da;
}

/**
 * Converts to fixed-scale string representation without floating-point rounding bugs.
 */
export function toFixedString(input: DecimalInput, decimals: number = 2): string {
  const rounded = roundHalfUp(input, decimals);
  const isNeg = rounded.coeff < ZERO_BIG;
  const absStr = (isNeg ? -rounded.coeff : rounded.coeff).toString();

  if (decimals === 0) {
    return `${isNeg ? "-" : ""}${absStr}`;
  }

  const padded = absStr.padStart(decimals + 1, "0");
  const intPart = padded.slice(0, padded.length - decimals);
  const fracPart = padded.slice(padded.length - decimals);
  return `${isNeg ? "-" : ""}${intPart}.${fracPart}`;
}

/**
 * Trims trailing zeroes safely while preserving exact numeric value.
 */
export function toPlainString(input: DecimalInput): string {
  const d = parseDecimal(input);
  if (d.scale === 0) return d.coeff.toString();
  const str = toFixedString(d, d.scale);
  return str.replace(/(\.\d*?[1-9])0+$/, "$1").replace(/\.0+$/, "");
}

/**
 * Formats an exact currency amount using Indian Lakh/Crore numbering safely without losing precision.
 */
export function formatInrCurrency(
  input: DecimalInput | null | undefined,
  options: { decimals?: number; currency?: string } = {}
): string {
  if (input === null || input === undefined) return "—";
  const parsed = tryParseDecimal(input);
  if (!parsed) return "—";

  const decimals = options.decimals ?? 2;
  const fixed = toFixedString(parsed, decimals);
  const isNeg = fixed.startsWith("-");
  const unsigned = isNeg ? fixed.slice(1) : fixed;
  const [intStr, fracStr] = unsigned.split(".");

  // Indian digit grouping: last 3 digits, then pairs of 2
  let grouped = intStr;
  if (intStr.length > 3) {
    const last3 = intStr.slice(-3);
    const rest = intStr.slice(0, -3);
    grouped = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + last3;
  }

  const symbol = options.currency === "INR" || !options.currency ? "₹" : `${options.currency} `;
  const showFrac = decimals > 0 && fracStr && Number(fracStr) !== 0;
  return `${isNeg ? "-" : ""}${symbol}${grouped}${showFrac ? `.${fracStr}` : ""}`;
}
