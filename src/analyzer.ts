import * as XLSX from "xlsx";

export type CellValue = string | number | boolean | null;
export type ColumnKind = "number" | "date" | "boolean" | "text" | "empty";

export interface ColumnAnalysis {
  name: string;
  kind: ColumnKind;
  filled: number;
  missing: number;
  unique: number;
  numeric?: {
    min: number;
    max: number;
    mean: number;
    median: number;
  };
  topValues?: Array<{ value: string; count: number }>;
}

export interface Analysis {
  fileName: string;
  sheetName: string;
  rowCount: number;
  columns: ColumnAnalysis[];
  preview: Array<Record<string, CellValue>>;
}

const MAX_ROWS = 100_000;
const PREVIEW_SIZE = 8;
const MAX_TOP_VALUES = 5;

function isMissing(value: unknown): boolean {
  return value === null || value === undefined || (typeof value === "string" && value.trim() === "");
}

function displayValue(value: unknown): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value);
}

function uniqueHeaders(rawHeaders: unknown[]): string[] {
  const used = new Map<string, number>();
  return rawHeaders.map((header, index) => {
    const base = isMissing(header) ? `Column ${index + 1}` : displayValue(header).trim();
    const count = (used.get(base) ?? 0) + 1;
    used.set(base, count);
    return count === 1 ? base : `${base} (${count})`;
  });
}

function inferKind(values: unknown[]): ColumnKind {
  const present = values.filter((value) => !isMissing(value));
  if (present.length === 0) return "empty";
  if (present.every((value) => typeof value === "boolean")) return "boolean";
  if (present.every((value) => value instanceof Date)) return "date";
  if (present.every((value) => typeof value === "number" && Number.isFinite(value))) return "number";
  return "text";
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1]! + sorted[middle]!) / 2
    : sorted[middle]!;
}

export function analyzeWorkbook(buffer: Buffer, fileName: string, requestedSheet?: string): Analysis {
  const workbook = XLSX.read(buffer, { type: "buffer", cellDates: true });
  const sheetName = requestedSheet && workbook.SheetNames.includes(requestedSheet)
    ? requestedSheet
    : workbook.SheetNames[0];
  if (!sheetName) throw new Error("The uploaded file does not contain a worksheet.");

  const sheet = workbook.Sheets[sheetName];
  if (!sheet) throw new Error("The selected worksheet could not be read.");

  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: null,
    raw: true,
    blankrows: false,
    range: 0,
  });
  if (matrix.length === 0) throw new Error("The selected worksheet is empty.");
  if (matrix.length > MAX_ROWS + 1) {
    throw new Error(`This worksheet has more than ${MAX_ROWS.toLocaleString()} data rows. Please upload a smaller file.`);
  }

  const width = matrix.reduce((maximum, row) => Math.max(maximum, row.length), 0);
  const headers = uniqueHeaders(Array.from({ length: width }, (_, index) => matrix[0]?.[index]));
  if (headers.length === 0) throw new Error("The selected worksheet does not have any columns.");

  const rows = matrix.slice(1).map((cells) =>
    headers.map((_, index) => {
      const value = cells?.[index];
      return isMissing(value) ? null : value as CellValue;
    }),
  );
  const columns = headers.map((name, index): ColumnAnalysis => {
    const values = rows.map((row) => row[index] ?? null);
    const present = values.filter((value) => !isMissing(value));
    const kind = inferKind(values);
    const result: ColumnAnalysis = {
      name,
      kind,
      filled: present.length,
      missing: rows.length - present.length,
      unique: new Set(present.map(displayValue)).size,
    };

    if (kind === "number") {
      const numbers = present as number[];
      result.numeric = {
        min: Math.min(...numbers),
        max: Math.max(...numbers),
        mean: numbers.reduce((sum, value) => sum + value, 0) / numbers.length,
        median: median(numbers),
      };
    } else if (kind === "text" || kind === "boolean") {
      const counts = new Map<string, number>();
      present.forEach((value) => {
        const label = displayValue(value);
        counts.set(label, (counts.get(label) ?? 0) + 1);
      });
      result.topValues = [...counts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, MAX_TOP_VALUES)
        .map(([value, count]) => ({ value, count }));
    }

    return result;
  });

  const preview = rows.slice(0, PREVIEW_SIZE).map((row) =>
    Object.fromEntries(headers.map((header, index) => [header, row[index] ?? null])),
  );

  return { fileName, sheetName, rowCount: rows.length, columns, preview };
}
