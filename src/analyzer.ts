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

export interface FarmerRegistration {
  rsbsaNo: string;
  farmerName: string | null;
  sex: string | null;
  dateOfBirth: string | null;
  age: number | null;
  province: string | null;
  municipality: string | null;
  barangay: string | null;
  crops: string[];
}

interface RegistrationAccumulator {
  registration: FarmerRegistration;
}

interface RegistrationRow {
  rsbsaNo: string;
  farmerName: string | null;
  sex: string | null;
  normalizedBirthDate: string | null;
  validBirthDate: boolean;
  age: number | null;
  province: string | null;
  municipality: string | null;
  barangay: string | null;
  cropName: string | null;
}

function addRegistration(
  registrations: Map<string, RegistrationAccumulator>,
  row: RegistrationRow,
): void {
  const accumulator = registrations.get(row.rsbsaNo);
  if (!accumulator) {
    const registration: FarmerRegistration = {
      rsbsaNo: row.rsbsaNo,
      farmerName: row.farmerName,
      sex: row.sex,
      dateOfBirth: row.normalizedBirthDate,
      age: row.validBirthDate ? row.age : null,
      province: row.province,
      municipality: row.municipality,
      barangay: row.barangay,
      crops: row.cropName ? [row.cropName] : [],
    };
    registrations.set(row.rsbsaNo, { registration });
    return;
  }
  const { registration } = accumulator;
  registration.farmerName ??= row.farmerName;
  registration.sex ??= row.sex;
  registration.province ??= row.province;
  registration.municipality ??= row.municipality;
  registration.barangay ??= row.barangay;
  if (row.validBirthDate && registration.age === null) {
    registration.dateOfBirth = row.normalizedBirthDate;
    registration.age = row.age;
  } else if (!registration.dateOfBirth && row.normalizedBirthDate) {
    registration.dateOfBirth = row.normalizedBirthDate;
  }
  if (row.cropName) registration.crops.push(row.cropName);
}

export interface GeographicSummary {
  records: number;
  farmersYes: number;
  fisherfolkYes: number;
  farmworkersYes: number;
  uniqueRsbsaRegistrations: number;
  farmersWithValidBirthDates: number;
  uniqueFarmerAgeSum: number;
  uniqueFarmerAgeCount: number;
  totalDeclaredCropRecords: number;
  duplicateRsbsaNumbers: number;
  extraDuplicateRows: number;
  monthlyTrend: Record<string, number>;
  cropCountByName: Record<string, number>;
  cropAreaByName: Record<string, number>;
  agencyCountByName: Record<string, number>;
  genderCountBySex: Record<string, number>;
  farmerAgeByBand: Record<string, number>;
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
  columns: Record<"farmer" | "fisherfolk" | "farmworker" | "rsbsaNo" | "dateCreated" | "province" | "municipality" | "barangay" | "cropName" | "cropArea" | "agency" | "farmerName" | "firstName" | "middleName" | "lastName" | "nameSuffix" | "sex" | "dateOfBirth", string | null>;
  locations: GeographicLocation[];
  summaries: Record<string, GeographicSummary>;
  registrations: FarmerRegistration[];
  locationPreviews?: Record<string, Array<Record<string, CellValue>>>;
  registrationsByLocation?: Record<string, FarmerRegistration[]>;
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
  dateCreated: ["datecreated", "createddate", "registrationdate"],
  province: ["province", "provincename", "provice", "farmeraddressprv"],
  municipality: ["municipality", "municipalityname", "citymunicipality", "municipal", "farmeraddressmun"],
  barangay: ["barangay", "barangayname", "brgy", "farmeraddressbrgy", "farmeraddressbgy"],
  cropName: ["cropname", "crop"],
  cropArea: ["croparea"],
  agency: ["agency", "agencyname", "agencyoffice", "assistingagency", "implementingagency", "partneragency"],
  farmerName: ["farmerfullname", "fullname", "farmername", "registrantname", "beneficiaryname", "applicantname", "name"],
  firstName: ["firstname", "farmerfirstname", "farmerfname", "fname", "givenname"],
  middleName: ["middlename", "farmermiddlename", "farmermname", "mname"],
  lastName: ["lastname", "farmerlastname", "farmerlname", "lname", "surname", "familyname"],
  nameSuffix: ["namesuffix", "farmernamesuffix", "suffix", "extensionname", "extname"],
  sex: ["sex", "gender", "farmersex", "farmergender"],
  dateOfBirth: ["dateofbirth", "dob", "birthday", "birthdate", "farmerdob", "farmerbirthdate", "farmerdateofbirth", "birthdateofregistrant"],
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

function validDateParts(year: number, month: number, day: number): Date | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)
    || year < 1 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, month - 1, day);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? date
    : null;
}

function birthDateValue(value: unknown): Date | null {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    return validDateParts(value.getUTCFullYear(), value.getUTCMonth() + 1, value.getUTCDate());
  }
  if (typeof value === "number") {
    const date = XLSX.SSF.parse_date_code(value);
    return date ? validDateParts(date.y, date.m, date.d) : null;
  }
  const text = textValue(value);
  if (!text) return null;
  const isoDate = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:$|T|\s)/);
  if (isoDate) return validDateParts(Number(isoDate[1]), Number(isoDate[2]), Number(isoDate[3]));
  const monthDayYear = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (monthDayYear) {
    return validDateParts(Number(monthDayYear[3]), Number(monthDayYear[1]), Number(monthDayYear[2]))
      ?? validDateParts(Number(monthDayYear[3]), Number(monthDayYear[2]), Number(monthDayYear[1]));
  }
  const parsed = new Date(text);
  return Number.isFinite(parsed.getTime())
    ? validDateParts(parsed.getUTCFullYear(), parsed.getUTCMonth() + 1, parsed.getUTCDate())
    : null;
}

function formatDate(value: Date): string {
  return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, "0")}-${String(value.getUTCDate()).padStart(2, "0")}`;
}

function ageOnDate(birthDate: Date, asOfDate: Date): number | null {
  let age = asOfDate.getUTCFullYear() - birthDate.getUTCFullYear();
  if (asOfDate.getUTCMonth() < birthDate.getUTCMonth()
    || (asOfDate.getUTCMonth() === birthDate.getUTCMonth() && asOfDate.getUTCDate() < birthDate.getUTCDate())) {
    age -= 1;
  }
  return age >= 0 ? age : null;
}

function genderCategory(sex: string | null): string {
  const value = sex?.trim();
  if (!value) return "Not specified";
  const normalized = value.toLowerCase();
  if (["f", "female", "woman", "women"].includes(normalized)) return "Female";
  if (["m", "male", "man", "men"].includes(normalized)) return "Male";
  return value;
}

function ageBand(age: number): string {
  if (age < 18) return "Under 18";
  if (age < 30) return "18-29";
  if (age < 45) return "30-44";
  if (age < 60) return "45-59";
  return "60+";
}

function emptyGeographicSummary(): GeographicSummary {
  return {
    records: 0,
    farmersYes: 0,
    fisherfolkYes: 0,
    farmworkersYes: 0,
    uniqueRsbsaRegistrations: 0,
    farmersWithValidBirthDates: 0,
    uniqueFarmerAgeSum: 0,
    uniqueFarmerAgeCount: 0,
    totalDeclaredCropRecords: 0,
    duplicateRsbsaNumbers: 0,
    extraDuplicateRows: 0,
    monthlyTrend: {},
    cropCountByName: {},
    cropAreaByName: {},
    agencyCountByName: {},
    genderCountBySex: {},
    farmerAgeByBand: {},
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
  const componentNameHeaders = [fields.firstName, fields.middleName, fields.lastName, fields.nameSuffix]
    .filter((index) => index >= 0)
    .map((index) => headers[index]!);
  columns.farmerName ??= componentNameHeaders.length ? componentNameHeaders.join(" + ") : null;
  const summaries = new Map<string, GeographicSummary>();
  const rsbsaOccurrences = new Map<string, {
    location: { province: string | null; municipality: string | null; barangay: string | null };
    groupCounts?: Map<string, number>;
  }>();
  const registrations = new Map<string, RegistrationAccumulator>();
  const registrationsByLocation = new Map<string, Map<string, RegistrationAccumulator>>();
  const locations = new Map<string, Map<string, Set<string>>>();
  const locationPreviews = new Map<string, Array<Record<string, CellValue>>>();
  const asOfDate = new Date();

  for (const row of rows) {
    const province = fields.province >= 0 ? textValue(row[fields.province]) : null;
    const municipality = fields.municipality >= 0 ? textValue(row[fields.municipality]) : null;
    const barangay = fields.barangay >= 0 ? textValue(row[fields.barangay]) : null;
    const locationPaths = locationPathKeys(province, municipality, barangay);
    const previewRow = Object.fromEntries(headers.map((header, index) => [header, row[index] ?? null]));
    for (const locationPath of locationPaths) {
      const locationPreview = locationPreviews.get(locationPath) ?? [];
      if (locationPreview.length < PREVIEW_SIZE) {
        locationPreview.push(previewRow);
        locationPreviews.set(locationPath, locationPreview);
      }
    }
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
    const month = fields.dateCreated >= 0 ? monthValue(row[fields.dateCreated]) : null;
    const rsbsaNo = fields.rsbsaNo >= 0 ? textValue(row[fields.rsbsaNo]) : null;
    const cropName = fields.cropName >= 0 ? textValue(row[fields.cropName]) : null;
    const agency = fields.agency >= 0 ? textValue(row[fields.agency]) : null;
    const cropAreaText = fields.cropArea >= 0 ? textValue(row[fields.cropArea]) : null;
    const cropArea = cropAreaText === null ? Number.NaN : Number(cropAreaText.replace(/,/g, ""));
    const farmerName = (fields.farmerName >= 0 ? textValue(row[fields.farmerName]) : null)
      ?? ([fields.firstName, fields.middleName, fields.lastName, fields.nameSuffix]
        .map((index) => index >= 0 ? textValue(row[index]) : null)
        .filter((part): part is string => part !== null)
        .join(" ") || null);
    const sex = fields.sex >= 0 ? textValue(row[fields.sex]) : null;
    const rawBirthDate = fields.dateOfBirth >= 0 ? textValue(row[fields.dateOfBirth]) : null;
    const parsedBirthDate = fields.dateOfBirth >= 0 ? birthDateValue(row[fields.dateOfBirth]) : null;
    const derivedAge = parsedBirthDate ? ageOnDate(parsedBirthDate, asOfDate) : null;
    const validBirthDate = derivedAge !== null && parsedBirthDate !== null;
    const normalizedBirthDate = validBirthDate ? formatDate(parsedBirthDate) : rawBirthDate;

    for (const locationPath of locationPaths) {
      registrationsByLocation.set(
        locationPath,
        registrationsByLocation.get(locationPath) ?? new Map<string, RegistrationAccumulator>(),
      );
      const summary = summaries.get(locationPath) ?? emptyGeographicSummary();
      summary.records += 1;
      if (farmerYes) summary.farmersYes += 1;
      if (fisherfolkYes) summary.fisherfolkYes += 1;
      if (farmworkerYes) summary.farmworkersYes += 1;
      if (month) summary.monthlyTrend[month] = (summary.monthlyTrend[month] ?? 0) + 1;
      if (cropName) summary.totalDeclaredCropRecords += 1;
      if (cropName) {
        summary.cropCountByName[cropName] = (summary.cropCountByName[cropName] ?? 0) + 1;
        if (Number.isFinite(cropArea)) {
          summary.cropAreaByName[cropName] = (summary.cropAreaByName[cropName] ?? 0) + cropArea;
        }
      }
      if (agency) {
        summary.agencyCountByName[agency] = (summary.agencyCountByName[agency] ?? 0) + 1;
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
        rsbsaOccurrences.set(rsbsaNo, {
          location: { province, municipality, barangay },
        });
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

      const registrationRow: RegistrationRow = {
        rsbsaNo,
        farmerName,
        sex,
        normalizedBirthDate,
        validBirthDate,
        age: derivedAge,
        province,
        municipality,
        barangay,
        cropName,
      };
      addRegistration(registrations, registrationRow);
      for (const locationPath of locationPaths) {
        addRegistration(registrationsByLocation.get(locationPath)!, registrationRow);
      }
    }
  }

  for (const [locationPath, scopedRegistrations] of registrationsByLocation) {
    const summary = summaries.get(locationPath);
    if (!summary) continue;
    for (const { registration } of scopedRegistrations.values()) {
      summary.uniqueRsbsaRegistrations += 1;
      const gender = genderCategory(registration.sex);
      summary.genderCountBySex[gender] = (summary.genderCountBySex[gender] ?? 0) + 1;
      if (registration.age !== null) {
        summary.farmersWithValidBirthDates += 1;
        summary.uniqueFarmerAgeSum += registration.age;
        summary.uniqueFarmerAgeCount += 1;
        const band = ageBand(registration.age);
        summary.farmerAgeByBand[band] = (summary.farmerAgeByBand[band] ?? 0) + 1;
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
    locationPreviews: Object.fromEntries(locationPreviews),
    registrationsByLocation: Object.fromEntries([...registrationsByLocation].map(([key, scoped]) => [
      key,
      [...scoped.values()]
        .map(({ registration }) => registration)
        .sort((a, b) => a.rsbsaNo.localeCompare(b.rsbsaNo)),
    ])),
    registrations: [...registrations.values()]
      .map(({ registration }) => registration)
      .sort((a, b) => a.rsbsaNo.localeCompare(b.rsbsaNo)),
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
