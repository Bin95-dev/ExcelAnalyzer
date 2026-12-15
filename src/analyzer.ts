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

export interface GeographicSummary {
  records: number;
  farmersYes: number;
  fisherfolkYes: number;
  farmworkersYes: number;
  farmerAgeSum: number;
  farmerAgeCount: number;
  duplicateRsbsaNumbers: number;
  extraDuplicateRows: number;
  monthlyTrend: Record<string, number>;
  cropCountByName: Record<string, number>;
  cropAreaByName: Record<string, number>;
  columnStats: Record<string, ColumnLocationSummary>;
}

export interface ColumnLocationSummary {
  filled: number;
  numericSum: number;
  numericCount: number;
}

export interface GeographicLocation {
  province: string;
  municipalities: Array<{ municipality: string; barangays: string[] }>;
}

export interface DomainAnalytics {
  columns: Record<"farmer" | "fisherfolk" | "farmworker" | "rsbsaNo" | "age" | "dateCreated" | "province" | "municipality" | "barangay" | "cropName" | "cropArea", string | null>;
  locations: GeographicLocation[];
  summaries: Record<string, GeographicSummary>;
}

export interface Analysis {
  fileName: string;
  sheetName: string;
  rowCount: number;
  columns: ColumnAnalysis[];
  preview: Array<Record<string, CellValue>>;
  domainAnalytics: DomainAnalytics;
}

const PREVIEW_SIZE = 8;
const MAX_TOP_VALUES = 5;
const DOMAIN_HEADERS = {
  farmer: ["farmer", "isfarmer", "farmerstatus", "farmerindicator", "farmerflag", "farmeryes", "farmerdeclaration"],
  fisherfolk: ["fisherfolk", "isfisherfolk", "fisherfolkstatus", "fisherfolkyes", "fisherfolkdeclaration", "fisher", "fisherman"],
  farmworker: ["farmworker", "isfarmworker", "farmworkerstatus", "farmworkerindicator", "farmworkeryes", "farmworkerdeclaration"],
  rsbsaNo: ["rsbsano", "rsbsanumber", "rsbsaregistrationnumber"],
  age: ["age", "ageyears"],
  dateCreated: ["datecreated", "createddate", "registrationdate"],
  province: ["province", "provincename", "provice", "farmeraddressprv"],
  municipality: ["municipality", "municipalityname", "citymunicipality", "municipal", "farmeraddressmun"],
  barangay: ["barangay", "barangayname", "brgy", "farmeraddressbrgy", "farmeraddressbgy"],
  cropName: ["cropname", "crop"],
  cropArea: ["croparea"],
} as const;

function normalizeHeader(value: unknown): string {
  return displayValue(value).toLowerCase().replace(/[^a-z0-9]/g, "");
}

function findHeaderIndex(headers: string[], aliases: readonly string[]): number {
  return headers.findIndex((header) => aliases.includes(normalizeHeader(header)));
}

function textValue(value: unknown): string | null {
  if (isMissing(value)) return null;
  const text = displayValue(value).trim();
  return text.length > 0 ? text : null;
}

function monthValue(value: unknown): string | null {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, "0")}`;
  }
  if (typeof value === "number") {
    const date = XLSX.SSF.parse_date_code(value);
    if (date && date.y > 0 && date.m >= 1 && date.m <= 12) {
      return `${date.y}-${String(date.m).padStart(2, "0")}`;
    }
  }
  const text = textValue(value);
  if (!text) return null;
  const yearMonth = text.match(/^(\d{4})[-/](\d{1,2})/);
  if (yearMonth) {
    const month = Number(yearMonth[2]);
    return month >= 1 && month <= 12 ? `${yearMonth[1]}-${String(month).padStart(2, "0")}` : null;
  }
  const parsed = new Date(text);
  return Number.isFinite(parsed.getTime())
    ? `${parsed.getUTCFullYear()}-${String(parsed.getUTCMonth() + 1).padStart(2, "0")}`
    : null;
}

function emptyGeographicSummary(): GeographicSummary {
  return {
    records: 0,
    farmersYes: 0,
    fisherfolkYes: 0,
    farmworkersYes: 0,
    farmerAgeSum: 0,
    farmerAgeCount: 0,
    duplicateRsbsaNumbers: 0,
    extraDuplicateRows: 0,
    monthlyTrend: {},
    cropCountByName: {},
    cropAreaByName: {},
    columnStats: {},
  };
}

function locationPathKeys(province: string | null, municipality: string | null, barangay: string | null): string[] {
  const keys = ["[]"];
  if (province) {
    keys.push(JSON.stringify([province]));
    if (municipality) {
      keys.push(JSON.stringify([province, municipality]));
      if (barangay) keys.push(JSON.stringify([province, municipality, barangay]));
    }
  }
  return keys;
}

function buildDomainAnalytics(rows: CellValue[][], headers: string[]): DomainAnalytics {
  const fields = Object.fromEntries(
    Object.entries(DOMAIN_HEADERS).map(([field, aliases]) => [field, findHeaderIndex(headers, aliases)]),
  ) as Record<keyof typeof DOMAIN_HEADERS, number>;
  const columns = Object.fromEntries(
    Object.entries(fields).map(([field, index]) => [field, index >= 0 ? headers[index] : null]),
  ) as DomainAnalytics["columns"];
  const summaries = new Map<string, GeographicSummary>();
  const rsbsaOccurrences = new Map<string, {
    location: { province: string | null; municipality: string | null; barangay: string | null };
    groupCounts?: Map<string, number>;
  }>();
  const locations = new Map<string, Map<string, Set<string>>>();

  for (const row of rows) {
    const province = fields.province >= 0 ? textValue(row[fields.province]) : null;
    const municipality = fields.municipality >= 0 ? textValue(row[fields.municipality]) : null;
    const barangay = fields.barangay >= 0 ? textValue(row[fields.barangay]) : null;
    const locationPaths = locationPathKeys(province, municipality, barangay);
    if (province) {
      if (municipality) {
        const municipalities = locations.get(province) ?? new Map<string, Set<string>>();
        const barangays = municipalities.get(municipality) ?? new Set<string>();
        if (barangay) barangays.add(barangay);
        municipalities.set(municipality, barangays);
        locations.set(province, municipalities);
      } else {
        locations.set(province, locations.get(province) ?? new Map<string, Set<string>>());
      }
    }

    const farmerYes = fields.farmer >= 0 && textValue(row[fields.farmer])?.toLowerCase() === "yes";
    const fisherfolkYes = fields.fisherfolk >= 0 && textValue(row[fields.fisherfolk])?.toLowerCase() === "yes";
    const farmworkerYes = fields.farmworker >= 0 && textValue(row[fields.farmworker])?.toLowerCase() === "yes";
    const ageText = fields.age >= 0 ? textValue(row[fields.age]) : null;
    const age = ageText === null ? Number.NaN : Number(ageText);
    const validFarmerAge = farmerYes && Number.isFinite(age) && age >= 0;
    const month = fields.dateCreated >= 0 ? monthValue(row[fields.dateCreated]) : null;
    const rsbsaNo = fields.rsbsaNo >= 0 ? textValue(row[fields.rsbsaNo]) : null;
    const cropName = fields.cropName >= 0 ? textValue(row[fields.cropName]) : null;
    const cropAreaText = fields.cropArea >= 0 ? textValue(row[fields.cropArea]) : null;
    const cropArea = cropAreaText === null ? Number.NaN : Number(cropAreaText.replace(/,/g, ""));

    for (const locationPath of locationPaths) {
      const summary = summaries.get(locationPath) ?? emptyGeographicSummary();
      summary.records += 1;
      if (farmerYes) summary.farmersYes += 1;
      if (fisherfolkYes) summary.fisherfolkYes += 1;
      if (farmworkerYes) summary.farmworkersYes += 1;
      if (validFarmerAge) {
        summary.farmerAgeSum += age;
        summary.farmerAgeCount += 1;
      }
      if (month) summary.monthlyTrend[month] = (summary.monthlyTrend[month] ?? 0) + 1;
      if (cropName) {
        summary.cropCountByName[cropName] = (summary.cropCountByName[cropName] ?? 0) + 1;
        if (Number.isFinite(cropArea)) {
          summary.cropAreaByName[cropName] = (summary.cropAreaByName[cropName] ?? 0) + cropArea;
        }
      }
      for (let columnIndex = 0; columnIndex < headers.length; columnIndex += 1) {
        const value = row[columnIndex];
        if (isMissing(value)) continue;
        const columnName = headers[columnIndex];
        if (!columnName) continue;
        const stats = summary.columnStats[columnName] ??= { filled: 0, numericSum: 0, numericCount: 0 };
        stats.filled += 1;
        if (typeof value === "number" && Number.isFinite(value)) {
          stats.numericSum += value;
          stats.numericCount += 1;
        }
      }
      summaries.set(locationPath, summary);
    }

    if (rsbsaNo) {
      const occurrence = rsbsaOccurrences.get(rsbsaNo);
      if (!occurrence) {
        rsbsaOccurrences.set(rsbsaNo, { location: { province, municipality, barangay } });
      } else {
        occurrence.groupCounts ??= new Map(
          locationPathKeys(
            occurrence.location.province,
            occurrence.location.municipality,
            occurrence.location.barangay,
          ).map((key) => [key, 1]),
        );
        for (const key of locationPaths) {
          occurrence.groupCounts.set(key, (occurrence.groupCounts.get(key) ?? 0) + 1);
        }
      }
    }
  }

  for (const occurrence of rsbsaOccurrences.values()) {
    if (!occurrence.groupCounts) continue;
    for (const [locationPath, count] of occurrence.groupCounts) {
      const summary = summaries.get(locationPath);
      if (!summary) continue;
      if (count > 1) {
        summary.duplicateRsbsaNumbers += 1;
        summary.extraDuplicateRows += count - 1;
      }
    }
  }

  return {
    columns,
    locations: [...locations.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([province, municipalities]) => ({
        province,
        municipalities: [...municipalities.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([municipality, barangays]) => ({
            municipality,
            barangays: [...barangays].sort((a, b) => a.localeCompare(b)),
          })),
      })),
    summaries: Object.fromEntries(summaries),
  };
}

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
      let min = Infinity;
      let max = -Infinity;
      let sum = 0;
      for (const value of numbers) {
        min = Math.min(min, value);
        max = Math.max(max, value);
        sum += value;
      }
      result.numeric = {
        min,
        max,
        mean: sum / numbers.length,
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
  const domainAnalytics = buildDomainAnalytics(rows, headers);

  return { fileName, sheetName, rowCount: rows.length, columns, preview, domainAnalytics };
}
