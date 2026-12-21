interface ColumnAnalysis {
  name: string;
}

interface GeographicSummary {
  records: number;
  farmersYes: number;
  fisherfolkYes: number;
  farmworkersYes: number;
  uniqueRsbsaRegistrations?: number;
  farmersWithValidBirthDates?: number;
  uniqueFarmerAgeSum?: number;
  uniqueFarmerAgeCount?: number;
  totalDeclaredCropRecords?: number;
  duplicateRsbsaNumbers: number;
  extraDuplicateRows: number;
  monthlyTrend: Record<string, number>;
  cropCountByName?: Record<string, number>;
  cropAreaByName?: Record<string, number>;
  agencyCountByName?: Record<string, number>;
  genderCountBySex?: Record<string, number>;
  farmerAgeByBand?: Record<string, number>;
}

interface FarmerRegistration {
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

interface GeographicLocation {
  province: string;
  municipalities: Array<{ municipality: string; barangays: string[] }>;
}

interface DomainAnalytics {
  columns: Record<"farmer" | "fisherfolk" | "farmworker" | "rsbsaNo" | "dateCreated" | "province" | "municipality" | "barangay" | "cropName" | "cropArea" | "agency" | "farmerName" | "firstName" | "middleName" | "lastName" | "nameSuffix" | "sex" | "dateOfBirth", string | null>;
  locations: GeographicLocation[];
  summaries: Record<string, GeographicSummary>;
  registrations?: FarmerRegistration[];
  registrationListShared?: boolean;
  locationPreviews?: Record<string, Array<Record<string, string | number | boolean | null>>>;
}

interface Analysis {
  fileName: string;
  sheetName: string;
  rowCount?: number;
  columns: ColumnAnalysis[];
  preview: Array<Record<string, string | number | boolean | null>>;
  publicPreviewColumns?: string[];
  domainAnalytics?: DomainAnalytics;
}

interface GeographicFilters {
  province?: string;
  municipality?: string;
  barangay?: string;
}

interface DashboardUser {
  id: string;
  username: string;
  firstName: string;
  middleName: string;
  lastName: string;
  level: "regional" | "provincial" | "municipal" | null;
  region: string;
  province: string;
  municipality: string;
  barangay: string;
  status: "active" | "inactive";
  canManage?: boolean;
  createdAt: string;
}

interface UserManagementOptions {
  region: string;
  levels: Array<"regional" | "provincial" | "municipal">;
  locations: GeographicLocation[];
}

interface AuditLogEntry {
  id: string;
  timestamp: string;
  actorName: string;
  actorUsername: string;
  actorLevel: string;
  actorScope: string;
  action: string;
  targetUsername: string;
  details: string;
}

interface AuditLogResponse {
  logs: AuditLogEntry[];
  page: number;
  pageSize: number;
  pageCount: number;
  total: number;
}

type TrackedAuditAction =
  | "registration_exported"
  | "registration_copied"
  | "registration_search_used"
  | "registration_filter_changed"
  | "registration_page_changed"
  | "location_filter_changed"
  | "chart_page_changed"
  | "trend_year_filter_changed"
  | "public_link_copied";

type CommodityGroup = "Rice" | "Corn" | "High Value Crops" | "Livestock" | "Poultry";

const commodityGroups: CommodityGroup[] = [
  "Rice",
  "Corn",
  "High Value Crops",
  "Livestock",
  "Poultry",
];
const farmerAgeBands = ["Under 18", "18-29", "30-44", "45-59", "60+"] as const;
const demographicColors = ["#287b52", "#c49335", "#64849a", "#c47a50", "#8067a8", "#538c85", "#73824a"];

function classifyCommodity(cropName: string): CommodityGroup {
  const normalized = cropName.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (/\b(rice|palay|paddy)\b/.test(normalized)) return "Rice";
  if (/\b(corn|maize|mais)\b/.test(normalized)) return "Corn";
  if (/\b(poultry|chicken|broiler|layer|duck|quail|turkey|goose|geese|pugo|itik|pato|manok)\b/.test(normalized)) {
    return "Poultry";
  }
  if (/\b(livestock|cattle|carabao|buffalo|cow|goat|sheep|swine|hogs?|pigs?|horse|rabbit|baka|kalabaw|kambing|baboy|kabayo)\b/.test(normalized)) {
    return "Livestock";
  }
  return "High Value Crops";
}

const form = document.querySelector<HTMLFormElement>("#upload-form")!;
const fileInput = document.querySelector<HTMLInputElement>("#file-input")!;
const dropZone = document.querySelector<HTMLElement>("#drop-zone")!;
const fileNameLabel = document.querySelector<HTMLElement>("#file-name")!;
const submitButton = document.querySelector<HTMLButtonElement>("#analyze-button")!;
const statusMessage = document.querySelector<HTMLElement>("#status-message")!;
const results = document.querySelector<HTMLElement>("#results")!;
const loginPanel = document.querySelector<HTMLElement>("#login-panel")!;
const loginForm = document.querySelector<HTMLFormElement>("#login-form")!;
const loginUsername = document.querySelector<HTMLInputElement>("#login-username")!;
const loginPassword = document.querySelector<HTMLInputElement>("#login-password")!;
const loginStatus = document.querySelector<HTMLElement>("#login-status")!;
const dashboard = document.querySelector<HTMLElement>("#dashboard")!;
const logoutButton = document.querySelector<HTMLButtonElement>("#logout-button")!;
const userLabel = document.querySelector<HTMLElement>("#user-label")!;
const adminPanel = document.querySelector<HTMLElement>("#admin-panel")!;
const userForm = document.querySelector<HTMLFormElement>("#user-form")!;
const userStatus = document.querySelector<HTMLElement>("#user-management-status")!;
const userTableBody = document.querySelector<HTMLElement>("#user-table-body")!;
const auditLogPanel = document.querySelector<HTMLElement>("#audit-log-panel")!;
const auditLogSearchInput = document.querySelector<HTMLInputElement>("#audit-log-search")!;
const auditLogTableBody = document.querySelector<HTMLElement>("#audit-log-table-body")!;
const auditLogResultCount = document.querySelector<HTMLElement>("#audit-log-result-count")!;
const auditLogPageLabel = document.querySelector<HTMLElement>("#audit-log-page-label")!;
const auditLogStatus = document.querySelector<HTMLElement>("#audit-log-status")!;
const auditLogPageSizeSelect = document.querySelector<HTMLSelectElement>("#audit-log-page-size")!;
const auditLogExportButton = document.querySelector<HTMLButtonElement>("#export-audit-logs")!;
const auditLogFirstButton = document.querySelector<HTMLButtonElement>("#audit-log-first")!;
const auditLogPreviousButton = document.querySelector<HTMLButtonElement>("#audit-log-previous")!;
const auditLogNextButton = document.querySelector<HTMLButtonElement>("#audit-log-next")!;
const auditLogLastButton = document.querySelector<HTMLButtonElement>("#audit-log-last")!;
const heroDescription = document.querySelector<HTMLElement>("#hero-description")!;
const formatList = document.querySelector<HTMLElement>("#format-list")!;
const createShareButton = document.querySelector<HTMLButtonElement>("#create-share")!;
const shareColumns = document.querySelector<HTMLFieldSetElement>("#share-columns")!;
const shareColumnsOptions = document.querySelector<HTMLElement>("#share-columns-options")!;
const copyShareButton = document.querySelector<HTMLButtonElement>("#copy-share")!;
const revokeShareButton = document.querySelector<HTMLButtonElement>("#revoke-share")!;
const shareUrlInput = document.querySelector<HTMLInputElement>("#share-url")!;
const shareStatus = document.querySelector<HTMLElement>("#share-status")!;
const publicMain = document.querySelector<HTMLElement>("#public-main")!;
const publicResults = document.querySelector<HTMLElement>("#public-results")!;
const privacyLabel = document.querySelector<HTMLElement>("#privacy-label")!;
let currentUser: DashboardUser | null = null;
let userManagementOptions: UserManagementOptions | null = null;
let editingUserId: string | null = null;
let managedUsers: DashboardUser[] = [];
const htmlEscapes: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
const escapeHtml = (value: unknown): string =>
  String(value ?? "").replace(/[&<>"']/g, (character) => htmlEscapes[character]!);
const numberFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const displayValue = (value: unknown): string => {
  if (typeof value === "number") return numberFormat.format(value);
  if (typeof value === "boolean") return value ? "True" : "False";
  return String(value ?? "—");
};
let registrationSearchValue = "";
let registrationSexValue = "";
let registrationCropValue = "";
let registrationPage = 1;
let registrationSearchAuditTimer = 0;
let auditLogPage = 1;
let auditLogPageSize = 50;
let auditLogPageCount = 1;
let auditLogSearchValue = "";
let auditLogRequestId = 0;
let auditLogSearchTimer = 0;
let trendYearValue = "";
let cropCountPage = 1;
let cropAreaPage = 1;
let agencyPage = 1;
const chartPageSize = 8;

function csvField(value: unknown): string {
  const text = String(value ?? "");
  const safeText = /^[\t\r ]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safeText.replace(/"/g, '""')}"`;
}

function downloadRegistrationCsv(registrations: FarmerRegistration[]): void {
  const headers = [
    "RSBSA Number",
    "Farmer's Full Name",
    "Sex",
    "Date of Birth",
    "Age",
    "Province",
    "Municipality",
    "Barangay",
    "All Declared Crops",
  ];
  const rows = registrations.map((registration) => [
    registration.rsbsaNo,
    registration.farmerName,
    registration.sex,
    registration.dateOfBirth,
    registration.age,
    registration.province,
    registration.municipality,
    registration.barangay,
    registration.crops.join(", "),
  ]);
  const csv = [headers, ...rows].map((row) => row.map(csvField).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "unique-rsbsa-registrations.csv";
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function chartPaginationHtml(prefix: string, totalItems: number, page: number): string {
  const pageCount = Math.ceil(totalItems / chartPageSize);
  if (pageCount <= 1) return "";
  const firstItem = (page - 1) * chartPageSize + 1;
  const lastItem = Math.min(page * chartPageSize, totalItems);
  return `<div class="chart-pagination">
    <span>Showing ${numberFormat.format(firstItem)}–${numberFormat.format(lastItem)} of ${numberFormat.format(totalItems)} crop names</span>
    <div>
      <button id="${prefix}-previous" class="button secondary" type="button" aria-label="Previous page" ${page <= 1 ? "disabled" : ""}>Previous</button>
      <span>Page ${numberFormat.format(page)} of ${numberFormat.format(pageCount)}</span>
      <button id="${prefix}-next" class="button secondary" type="button" aria-label="Next page" ${page >= pageCount ? "disabled" : ""}>Next</button>
    </div>
  </div>`;
}

async function apiJson<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, options);
  const body = await response.json() as T | { error?: string };
  if (!response.ok) throw new Error((body as { error?: string }).error ?? "The request could not be completed.");
  return body as T;
}

async function sendAuditEvent(action: TrackedAuditAction, count?: number): Promise<void> {
  if (!currentUser) return;
  await apiJson<{ success: boolean }>("/api/audit-events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...(count === undefined ? {} : { count }) }),
  });
}

function trackAuditEvent(action: TrackedAuditAction): void {
  if (!currentUser) return;
  void sendAuditEvent(action).catch((error: unknown) => {
    const status = results.querySelector<HTMLElement>("#registration-action-status");
    if (!status) return;
    status.textContent = error instanceof Error ? error.message : "The activity could not be recorded.";
    status.className = "status error";
  });
}

async function loadUsers(): Promise<void> {
  try {
    const users = await apiJson<DashboardUser[]>("/api/users");
    managedUsers = users;
    userTableBody.innerHTML = users.map((user) => {
      const fullName = [user.firstName, user.middleName, user.lastName].filter(Boolean).join(" ");
      const actions = [
        user.canManage || user.id === currentUser?.id
          ? `<button class="user-table-action" data-edit-user="${escapeHtml(user.id)}" type="button">Edit</button>`
          : "",
        user.canManage
          ? `<button class="user-table-action" data-delete-user="${escapeHtml(user.id)}" type="button">Delete</button>`
          : "",
      ].filter(Boolean).join(" ");
      return `<tr>
        <td>${escapeHtml(fullName || "Name not assigned")}</td>
        <td>${escapeHtml(user.username)}</td>
        <td>${escapeHtml(user.level ? `${user.level[0]!.toUpperCase()}${user.level.slice(1)}` : "Unassigned")}</td>
        <td>${escapeHtml(user.region || "—")}</td>
        <td>${escapeHtml(user.province || "All provinces")}</td>
        <td>${escapeHtml(user.municipality || "All municipalities")}</td>
        <td>${escapeHtml(user.barangay || "All barangays")}</td>
        <td><span class="account-status ${user.status}">${user.status === "active" ? "Active" : "Inactive"}</span></td>
        <td>${actions || "—"}</td>
      </tr>`;
    }).join("");
  } catch (error) {
    userStatus.textContent = error instanceof Error ? error.message : "Users could not be loaded.";
    userStatus.className = "status error";
  }
}

async function loadAuditLogs(): Promise<void> {
  if (currentUser?.level !== "regional") return;
  const requestId = ++auditLogRequestId;
  auditLogStatus.textContent = "";
  auditLogStatus.className = "status";
  try {
    const query = new URLSearchParams({
      page: String(auditLogPage),
      pageSize: String(auditLogPageSize),
      search: auditLogSearchValue,
    });
    const result = await apiJson<AuditLogResponse>(`/api/admin/logs?${query}`);
    if (requestId !== auditLogRequestId) return;
    auditLogPage = result.page;
    auditLogPageSize = result.pageSize;
    auditLogPageCount = result.pageCount;
    auditLogTableBody.innerHTML = result.logs.length
      ? result.logs.map((entry) => {
          const date = new Date(entry.timestamp);
          const formattedDate = Number.isNaN(date.getTime()) ? entry.timestamp : date.toLocaleString();
          const action = entry.action.split("_").map((part) => userLevelLabel(part)).join(" ");
          return `<tr>
            <td>${escapeHtml(formattedDate)}</td>
            <td>${escapeHtml(entry.actorName)} <span class="audit-log-username">(${escapeHtml(entry.actorUsername)})</span><br /><span class="audit-log-username">${escapeHtml(entry.actorLevel)}${entry.actorScope ? ` · ${escapeHtml(entry.actorScope)}` : ""}</span></td>
            <td>${escapeHtml(action)}</td>
            <td>${escapeHtml(entry.targetUsername || "—")}</td>
            <td>${escapeHtml(entry.details || "—")}</td>
          </tr>`;
        }).join("")
      : '<tr><td colspan="5" class="registration-empty-cell">No audit events match this search.</td></tr>';
    const firstDisplayed = result.total ? ((result.page - 1) * result.pageSize) + 1 : 0;
    const lastDisplayed = Math.min(result.page * result.pageSize, result.total);
    auditLogResultCount.textContent =
      `Showing ${numberFormat.format(firstDisplayed)}–${numberFormat.format(lastDisplayed)} of ${numberFormat.format(result.total)} audit events`;
    auditLogPageLabel.textContent = `Page ${numberFormat.format(result.page)} of ${numberFormat.format(result.pageCount)}`;
    auditLogFirstButton.disabled = result.page <= 1;
    auditLogPreviousButton.disabled = result.page <= 1;
    auditLogNextButton.disabled = result.page >= result.pageCount;
    auditLogLastButton.disabled = result.page >= result.pageCount;
    auditLogExportButton.disabled = result.total === 0;
  } catch (error) {
    if (requestId !== auditLogRequestId) return;
    auditLogStatus.textContent = error instanceof Error ? error.message : "Audit logs could not be loaded.";
    auditLogStatus.className = "status error";
  }
}

auditLogSearchInput.addEventListener("input", () => {
  auditLogSearchValue = auditLogSearchInput.value;
  auditLogPage = 1;
  window.clearTimeout(auditLogSearchTimer);
  auditLogSearchTimer = window.setTimeout(() => { void loadAuditLogs(); }, 250);
});
auditLogPageSizeSelect.addEventListener("change", () => {
  auditLogPageSize = Number(auditLogPageSizeSelect.value);
  auditLogPage = 1;
  void loadAuditLogs();
});
auditLogFirstButton.addEventListener("click", () => {
  auditLogPage = 1;
  void loadAuditLogs();
});
auditLogPreviousButton.addEventListener("click", () => {
  auditLogPage = Math.max(1, auditLogPage - 1);
  void loadAuditLogs();
});
auditLogNextButton.addEventListener("click", () => {
  auditLogPage = Math.min(auditLogPageCount, auditLogPage + 1);
  void loadAuditLogs();
});
auditLogLastButton.addEventListener("click", () => {
  auditLogPage = auditLogPageCount;
  void loadAuditLogs();
});
auditLogExportButton.addEventListener("click", async () => {
  auditLogExportButton.disabled = true;
  auditLogStatus.textContent = "";
  auditLogStatus.className = "status";
  try {
    const query = new URLSearchParams({ search: auditLogSearchValue });
    const response = await fetch(`/api/admin/logs/export?${query}`);
    if (!response.ok) {
      const errorText = await response.text();
      let message = errorText || "The audit logs could not be exported.";
      try {
        const errorBody = JSON.parse(errorText) as { error?: string };
        message = errorBody.error || message;
      } catch {
        message = errorText || "The audit logs could not be exported.";
      }
      throw new Error(message);
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "audit-logs.csv";
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    await loadAuditLogs();
    auditLogStatus.textContent = "Filtered audit logs exported.";
  } catch (error) {
    auditLogStatus.textContent = error instanceof Error ? error.message : "The audit logs could not be exported.";
    auditLogStatus.className = "status error";
  } finally {
    auditLogExportButton.disabled = false;
  }
});

function userLevelLabel(level: string): string {
  return level[0]!.toUpperCase() + level.slice(1);
}

function populateUserFormLevels(selectedLevel = ""): void {
  const levelSelect = document.querySelector<HTMLSelectElement>("#user-level")!;
  const levels = userManagementOptions?.levels ?? [];
  const options = [...new Set([...levels, ...(selectedLevel ? [selectedLevel as UserManagementOptions["levels"][number]] : [])])];
  levelSelect.innerHTML = `<option value="">Select level</option>${options.map((level) =>
    `<option value="${level}"${level === selectedLevel ? " selected" : ""}>${userLevelLabel(level)}</option>`,
  ).join("")}`;
}

function updateUserLocationFields(
  selectedProvince = document.querySelector<HTMLSelectElement>("#user-province")?.value ?? "",
  selectedMunicipality = document.querySelector<HTMLSelectElement>("#user-municipality")?.value ?? "",
): void {
  const level = document.querySelector<HTMLSelectElement>("#user-level")!.value;
  const provinceSelect = document.querySelector<HTMLSelectElement>("#user-province")!;
  const municipalitySelect = document.querySelector<HTMLSelectElement>("#user-municipality")!;
  const barangaySelect = document.querySelector<HTMLSelectElement>("#user-barangay")!;
  const locations = userManagementOptions?.locations ?? [];
  const isRegional = level === "regional";
  const provinces = locations.map((location) => location.province);
  const province = !level || isRegional ? "" : provinces.includes(selectedProvince) ? selectedProvince : provinces[0] ?? "";
  provinceSelect.innerHTML = `<option value="">${isRegional ? "All provinces" : "Select province"}</option>${provinces.map((name) =>
    `<option value="${escapeHtml(name)}"${name === province ? " selected" : ""}>${escapeHtml(name)}</option>`,
  ).join("")}`;
  provinceSelect.disabled = !level || isRegional || provinces.length === 0;

  const provinceLocation = locations.find((location) => location.province === province);
  const municipalities = provinceLocation?.municipalities ?? [];
  const municipality = level === "municipal" && municipalities.some((item) => item.municipality === selectedMunicipality)
    ? selectedMunicipality
    : level === "municipal" ? municipalities[0]?.municipality ?? "" : "";
  const municipalityPlaceholder = level === "provincial" ? "All municipalities in province" : "Select municipality";
  municipalitySelect.innerHTML = `<option value="">${municipalityPlaceholder}</option>${municipalities.map((item) =>
    `<option value="${escapeHtml(item.municipality)}"${item.municipality === municipality ? " selected" : ""}>${escapeHtml(item.municipality)}</option>`,
  ).join("")}`;
  municipalitySelect.disabled = !level || isRegional || level === "provincial" || municipalities.length === 0;

  const barangays = level === "regional"
    ? locations.flatMap((location) => location.municipalities.flatMap((item) => item.barangays))
    : level === "provincial"
      ? municipalities.flatMap((item) => item.barangays)
      : municipalities.find((item) => item.municipality === municipality)?.barangays ?? [];
  barangaySelect.innerHTML = barangays.map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join("");
  barangaySelect.disabled = true;
  barangaySelect.size = Math.min(Math.max(barangays.length, 2), 5);
  provinceSelect.required = level === "provincial" || level === "municipal";
  municipalitySelect.required = level === "municipal";
}

async function loadUserManagementOptions(): Promise<void> {
  userManagementOptions = await apiJson<UserManagementOptions>("/api/users/options");
  document.querySelector<HTMLSelectElement>("#user-region")!.innerHTML =
    `<option value="${escapeHtml(userManagementOptions.region)}">${escapeHtml(userManagementOptions.region)}</option>`;
  populateUserFormLevels();
  updateUserLocationFields();
}

function resetUserForm(): void {
  userForm.reset();
  editingUserId = null;
  document.querySelector<HTMLInputElement>("#user-password")!.required = true;
  document.querySelector<HTMLInputElement>("#user-password")!.placeholder = "";
  document.querySelector<HTMLSelectElement>("#user-level")!.disabled = false;
  document.querySelector<HTMLSelectElement>("#user-status")!.disabled = false;
  document.querySelector<HTMLButtonElement>("#cancel-user-edit")!.classList.add("hidden");
  document.querySelector<HTMLButtonElement>("#submit-user")!.textContent = "Add user";
  populateUserFormLevels();
  updateUserLocationFields("", "");
}

function beginUserEdit(userId: string): void {
  const user = managedUsers.find((candidate) => candidate.id === userId);
  if (!user) return;
  editingUserId = user.id;
  document.querySelector<HTMLInputElement>("#user-first-name")!.value = user.firstName;
  document.querySelector<HTMLInputElement>("#user-middle-name")!.value = user.middleName;
  document.querySelector<HTMLInputElement>("#user-last-name")!.value = user.lastName;
  document.querySelector<HTMLInputElement>("#user-username")!.value = user.username;
  const passwordInput = document.querySelector<HTMLInputElement>("#user-password")!;
  passwordInput.value = "";
  passwordInput.required = false;
  passwordInput.placeholder = "Leave blank to keep current password";
  populateUserFormLevels(user.level ?? "");
  const selfEdit = user.id === currentUser?.id;
  const levelSelect = document.querySelector<HTMLSelectElement>("#user-level")!;
  levelSelect.disabled = selfEdit;
  levelSelect.value = user.level ?? "";
  document.querySelector<HTMLSelectElement>("#user-region")!.value = user.region || userManagementOptions?.region || "";
  document.querySelector<HTMLSelectElement>("#user-status")!.value = user.status === "active" ? "true" : "false";
  document.querySelector<HTMLSelectElement>("#user-status")!.disabled = selfEdit;
  updateUserLocationFields(user.province, user.municipality);
  if (selfEdit) {
    document.querySelector<HTMLSelectElement>("#user-province")!.disabled = true;
    document.querySelector<HTMLSelectElement>("#user-municipality")!.disabled = true;
  }
  document.querySelector<HTMLButtonElement>("#cancel-user-edit")!.classList.remove("hidden");
  document.querySelector<HTMLButtonElement>("#submit-user")!.textContent = "Save changes";
  userStatus.textContent = `Editing ${[user.firstName, user.middleName, user.lastName].filter(Boolean).join(" ") || user.username}.`;
  userStatus.className = "status";
  userForm.scrollIntoView({ behavior: "smooth", block: "center" });
}

function renderShareColumnOptions(columns: string[], selectedColumns: string[]): void {
  shareColumns.disabled = columns.length === 0;
  shareColumnsOptions.innerHTML = columns.length
    ? columns.map((column, index) => `
        <label class="share-column-option" for="share-column-${index}">
          <input id="share-column-${index}" type="checkbox" value="${escapeHtml(column)}"${selectedColumns.includes(column) ? " checked" : ""} />
          <span title="${escapeHtml(column)}">${escapeHtml(column)}</span>
        </label>`).join("")
    : `<p class="muted small">Upload a spreadsheet to choose preview fields.</p>`;
}

async function loadShareLink(): Promise<void> {
  try {
    const share = await apiJson<{
      reportAvailable: boolean;
      url: string | null;
      columns: string[];
      previewColumns: string[];
    }>("/api/share");
    renderShareColumnOptions(share.columns, share.previewColumns);
    createShareButton.disabled = !share.reportAvailable;
    createShareButton.textContent = share.url ? "Regenerate public link" : "Create public link";
    shareUrlInput.value = share.url ? new URL(share.url, window.location.origin).href : "";
    shareUrlInput.classList.toggle("hidden", !share.url);
    copyShareButton.classList.toggle("hidden", !share.url);
    revokeShareButton.classList.toggle("hidden", !share.url);
    shareStatus.textContent = share.url
      ? share.previewColumns.length
        ? `Public link active · ${share.previewColumns.length} selected preview field${share.previewColumns.length === 1 ? "" : "s"} shared; no charts or aggregates are shared.`
        : "Public link active · no spreadsheet fields or aggregate data are shared."
      : share.reportAvailable
        ? "No public link is active. Select any safe preview fields before sharing."
        : "Upload a spreadsheet before creating a link.";
    shareStatus.className = "status";
  } catch (error) {
    shareStatus.textContent = error instanceof Error ? error.message : "The public link settings could not be loaded.";
    shareStatus.className = "status error";
  }
}

async function loadReport(user: DashboardUser): Promise<void> {
  try {
    const { analysis } = await apiJson<{ analysis: Analysis | null }>("/api/report");
    if (analysis) {
      const filters: GeographicFilters = user.level === "provincial" || user.level === "municipal"
        ? { province: user.province }
        : {};
      if (user.level === "municipal") filters.municipality = user.municipality;
      renderResults(analysis, user.level === "regional", results, false, filters);
      return;
    }
    results.innerHTML = `<div class="no-report"><h2>No shared report yet</h2><p class="muted">${user.level === "regional"
      ? "Upload a spreadsheet to publish its analytics for signed-in viewers."
      : "An administrator has not uploaded a spreadsheet yet."}</p></div>`;
    results.classList.remove("hidden");
  } catch (error) {
    results.innerHTML = `<div class="no-report"><p class="status error">${escapeHtml(error instanceof Error ? error.message : "The shared report could not be loaded.")}</p></div>`;
    results.classList.remove("hidden");
  }
}

async function showDashboard(user: DashboardUser): Promise<void> {
  currentUser = user;
  loginPanel.classList.add("hidden");
  dashboard.classList.remove("hidden");
  logoutButton.classList.remove("hidden");
  userLabel.classList.remove("hidden");
  const fullName = [user.firstName, user.middleName, user.lastName].filter(Boolean).join(" ");
  userLabel.textContent = `${fullName || user.username} · ${userLevelLabel(user.level ?? "unassigned")}`;

  const uploadCard = document.querySelector<HTMLElement>(".upload-card");
  const sharePanel = document.querySelector<HTMLElement>(".share-panel")!;
  if (user.level === "regional") {
    uploadCard?.classList.remove("hidden");
    heroDescription.textContent = "Upload an Excel or CSV file to refresh the shared report for your team.";
    formatList.innerHTML = "<span><b>✓</b> Excel files</span><span><b>✓</b> CSV files</span><span><b>✓</b> Shared analytics</span>";
    await loadShareLink();
  } else {
    uploadCard?.classList.add("hidden");
    heroDescription.textContent = "Manage accounts and explore the latest report within your assigned location.";
    formatList.innerHTML = "<span><b>✓</b> Location-scoped access</span><span><b>✓</b> Shared charts</span><span><b>✓</b> Account management</span>";
  }
  adminPanel.classList.remove("hidden");
  sharePanel.classList.toggle("hidden", user.level !== "regional");
  auditLogPanel.classList.toggle("hidden", user.level !== "regional");
  await Promise.all([
    loadUserManagementOptions(),
    loadUsers(),
    ...(user.level === "regional" ? [loadAuditLogs()] : []),
  ]);
  await loadReport(user);
}

async function showSignedOut(): Promise<void> {
  currentUser = null;
  dashboard.classList.add("hidden");
  loginPanel.classList.remove("hidden");
  logoutButton.classList.add("hidden");
  userLabel.classList.add("hidden");
  loginPassword.value = "";
  results.classList.add("hidden");
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  loginStatus.textContent = "";
  loginStatus.className = "status";
  try {
    const result = await apiJson<{ user: DashboardUser }>("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: loginUsername.value, password: loginPassword.value }),
    });
    loginPassword.value = "";
    await showDashboard(result.user);
  } catch (error) {
    loginStatus.textContent = error instanceof Error ? error.message : "Sign-in failed.";
    loginStatus.className = "status error";
  }
});

logoutButton.addEventListener("click", async () => {
  try {
    await apiJson<{ success: boolean }>("/api/logout", { method: "POST" });
  } finally {
    await showSignedOut();
  }
});

createShareButton.addEventListener("click", async () => {
  createShareButton.disabled = true;
  shareStatus.textContent = "";
  try {
    const previewColumns = [...shareColumnsOptions.querySelectorAll<HTMLInputElement>("input[type=checkbox]:checked")]
      .map((input) => input.value);
    await apiJson<{ url: string }>("/api/share", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ previewColumns }),
    });
    await loadShareLink();
    await loadAuditLogs();
    shareStatus.textContent = previewColumns.length
      ? `Public link created with ${previewColumns.length} selected preview field${previewColumns.length === 1 ? "" : "s"}. No charts, aggregates, or unselected fields are shared; any previous link has been revoked.`
      : "Public link created without spreadsheet fields or aggregate data. Any previous link has been revoked.";
    shareStatus.className = "status";
  } catch (error) {
    shareStatus.textContent = error instanceof Error ? error.message : "The public link could not be created.";
    shareStatus.className = "status error";
  } finally {
    createShareButton.disabled = false;
  }
});

copyShareButton.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(shareUrlInput.value);
  } catch {
    shareUrlInput.focus();
    shareUrlInput.select();
    shareStatus.textContent = "Select and copy the link above.";
    shareStatus.className = "status";
    return;
  }
  try {
    await sendAuditEvent("public_link_copied");
    shareStatus.textContent = "Public link copied.";
    shareStatus.className = "status";
  } catch (error) {
    shareStatus.textContent = `Link copied, but the activity could not be recorded: ${error instanceof Error ? error.message : "unknown error"}`;
    shareStatus.className = "status error";
  }
});

revokeShareButton.addEventListener("click", async () => {
  revokeShareButton.disabled = true;
  try {
    await apiJson<{ success: boolean }>("/api/share", { method: "DELETE" });
    shareUrlInput.value = "";
    await loadShareLink();
    await loadAuditLogs();
    shareStatus.textContent = "Public link revoked.";
    shareStatus.className = "status";
  } catch (error) {
    shareStatus.textContent = error instanceof Error ? error.message : "The public link could not be revoked.";
    shareStatus.className = "status error";
  } finally {
    revokeShareButton.disabled = false;
  }
});

userForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const username = document.querySelector<HTMLInputElement>("#user-username")!.value.trim();
  const password = document.querySelector<HTMLInputElement>("#user-password")!.value;
  const level = document.querySelector<HTMLSelectElement>("#user-level")!.value;
  const isActive = document.querySelector<HTMLSelectElement>("#user-status")!.value === "true";
  const body = {
    firstName: document.querySelector<HTMLInputElement>("#user-first-name")!.value.trim(),
    middleName: document.querySelector<HTMLInputElement>("#user-middle-name")!.value.trim(),
    lastName: document.querySelector<HTMLInputElement>("#user-last-name")!.value.trim(),
    username,
    password,
    level,
    region: document.querySelector<HTMLSelectElement>("#user-region")!.value,
    province: level === "regional" ? "" : document.querySelector<HTMLSelectElement>("#user-province")!.value,
    municipality: level === "municipal" ? document.querySelector<HTMLSelectElement>("#user-municipality")!.value : "",
    isActive,
  };
  userStatus.textContent = "";
  userStatus.className = "status";
  try {
    const savedUser = await apiJson<DashboardUser>(
      editingUserId ? `/api/users/${encodeURIComponent(editingUserId)}` : "/api/users",
      {
      method: editingUserId ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const wasEditing = Boolean(editingUserId);
    if (savedUser.id === currentUser?.id) {
      currentUser = savedUser;
      const name = [savedUser.firstName, savedUser.middleName, savedUser.lastName].filter(Boolean).join(" ");
      userLabel.textContent = `${name || savedUser.username} · ${userLevelLabel(savedUser.level ?? "unassigned")}`;
    }
    resetUserForm();
    userStatus.textContent = wasEditing ? "User updated." : "User added.";
    userStatus.className = "status";
    await loadUsers();
    await loadAuditLogs();
  } catch (error) {
    userStatus.textContent = error instanceof Error ? error.message : "User could not be added.";
    userStatus.className = "status error";
  }
});

document.querySelector<HTMLSelectElement>("#user-level")!.addEventListener("change", () => {
  updateUserLocationFields("", "");
});
document.querySelector<HTMLSelectElement>("#user-province")!.addEventListener("change", () => {
  updateUserLocationFields(document.querySelector<HTMLSelectElement>("#user-province")!.value, "");
});
document.querySelector<HTMLSelectElement>("#user-municipality")!.addEventListener("change", () => {
  updateUserLocationFields(
    document.querySelector<HTMLSelectElement>("#user-province")!.value,
    document.querySelector<HTMLSelectElement>("#user-municipality")!.value,
  );
});
document.querySelector<HTMLButtonElement>("#cancel-user-edit")!.addEventListener("click", resetUserForm);

userTableBody.addEventListener("click", async (event) => {
  const editButton = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-edit-user]");
  if (editButton) {
    beginUserEdit(editButton.dataset.editUser ?? "");
    return;
  }
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-delete-user]");
  if (!button) return;
  if (!window.confirm("Delete this user?")) return;
  try {
    await apiJson<{ success: boolean }>(`/api/users/${encodeURIComponent(button.dataset.deleteUser ?? "")}`, {
      method: "DELETE",
    });
    userStatus.textContent = "User deleted.";
    userStatus.className = "status";
    await loadUsers();
    await loadAuditLogs();
  } catch (error) {
    userStatus.textContent = error instanceof Error ? error.message : "User could not be deleted.";
    userStatus.className = "status error";
  }
});

function setFile(file?: File): void {
  if (!file) return;
  const extension = file.name.split(".").pop()?.toLowerCase();
  if (!["csv", "xlsx", "xls"].includes(extension ?? "")) {
    statusMessage.textContent = "Choose a .csv, .xlsx, or .xls file.";
    statusMessage.className = "status error";
    return;
  }
  const transfer = new DataTransfer();
  transfer.items.add(file);
  fileInput.files = transfer.files;
  fileNameLabel.textContent = file.name;
  statusMessage.textContent = "";
  statusMessage.className = "status";
}

function renderResults(
  data: Analysis,
  canUpload: boolean,
  target: HTMLElement = results,
  isPublic = false,
  filters: GeographicFilters = {},
  scrollToReport = true,
): void {
  const previewColumns = isPublic
    ? data.columns.filter((column) => data.publicPreviewColumns?.includes(column.name))
    : data.columns;
  const previewHtml = isPublic && previewColumns.length === 0
    ? `<div class="empty-preview">No row-preview fields were selected for this public report.</div>`
    : data.preview.length
      ? `<div class="table-wrap"><table><thead><tr>${previewColumns.map((column) => `<th>${escapeHtml(column.name)}</th>`).join("")}</tr></thead><tbody>${data.preview.map((row) =>
        `<tr>${previewColumns.map((column) => `<td title="${escapeHtml(displayValue(row[column.name]))}">${escapeHtml(displayValue(row[column.name]))}</td>`).join("")}</tr>`,
      ).join("")}</tbody></table></div>`
      : `<div class="empty-preview">${data.rowCount
        ? "No location-scoped sample is available in this saved report. Re-analyze the spreadsheet to generate it."
        : "This sheet has headers but no data rows."}</div>`;
  const domain = data.domainAnalytics;
  const province = !isPublic && currentUser && currentUser.level !== "regional"
    ? currentUser.province
    : filters.province ?? "";
  const municipality = !isPublic && currentUser?.level === "municipal"
    ? currentUser.municipality
    : filters.municipality ?? "";
  const barangay = filters.barangay ?? "";
  const locationPath = barangay
    ? [province, municipality, barangay]
    : municipality
      ? [province, municipality]
      : province
        ? [province]
        : [];
  const defaultDomainSummary: GeographicSummary = {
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
  };
  const domainSummary = domain?.summaries[JSON.stringify(locationPath)]
    ?? domain?.summaries["[]"]
    ?? defaultDomainSummary;
  const selectedLocationParts = [
    province ? `Province: ${province}` : "",
    municipality ? `Municipality: ${municipality}` : "",
    barangay ? `Barangay: ${barangay}` : "",
  ].filter(Boolean);
  const selectedLocationHtml = selectedLocationParts.length
    ? selectedLocationParts.map((part) => `<span class="active-filter-chip">${escapeHtml(part)}</span>`).join("")
    : `<span class="active-filter-chip all-locations-chip">All locations</span>`;
  const hasClearableFilters = currentUser?.level === "regional"
    ? Boolean(province || municipality || barangay)
    : currentUser?.level === "provincial"
      ? Boolean(municipality || barangay)
      : currentUser?.level === "municipal"
        ? Boolean(barangay)
        : Boolean(province || municipality || barangay);
  const selectedProvince = domain?.locations.find((item) => item.province === province);
  const municipalityOptions = selectedProvince?.municipalities ?? [];
  const selectedMunicipality = municipalityOptions.find((item) => item.municipality === municipality);
  const barangayOptions = selectedMunicipality?.barangays ?? [];
  const makeOptions = (items: string[], selected: string, label: string): string =>
    `<option value="">All ${label}</option>${items.map((item) =>
      `<option value="${escapeHtml(item)}"${item === selected ? " selected" : ""}>${escapeHtml(item)}</option>`,
    ).join("")}`;
  const missingDomainFields = domain
    ? Object.entries({
        farmer: "farmer status",
        fisherfolk: "fisherfolk status",
        farmworker: "farmworker status",
        rsbsaNo: "RSBSA number",
        dateCreated: "date_created",
        province: "province",
        municipality: "municipality",
        barangay: "barangay",
        cropName: "cropname",
        cropArea: "crop_area",
        agency: "agency",
        farmerName: "farmer name",
        sex: "sex",
        dateOfBirth: "date of birth",
      }).filter(([key]) => !domain.columns[key as keyof DomainAnalytics["columns"]])
        .map(([, label]) => label)
    : [];
  const domainNotice = !domain
    ? `<p class="domain-note">This saved report predates these statistics. Re-upload the spreadsheet to calculate them.</p>`
    : missingDomainFields.length
      ? `<p class="domain-note">Could not match these fields: ${missingDomainFields.map(escapeHtml).join(", ")}. Rename the spreadsheet headers and re-upload to include those statistics.</p>`
      : "";
  const detectedColumns = domain
    ? Object.entries(domain.columns).map(([field, header]) =>
        `<span class="detected-field"><strong>${escapeHtml(field)}</strong> ${header ? escapeHtml(header) : "not detected"}</span>`,
      ).join("")
    : "";
  const availableTrendEntries = Object.entries(domainSummary.monthlyTrend)
    .filter(([month, count]) => /^\d{4}-\d{2}$/.test(month) && Number.isFinite(count) && count >= 0)
    .sort(([a], [b]) => a.localeCompare(b));
  const trendYears = [...new Set(availableTrendEntries.map(([month]) => month.slice(0, 4)))]
    .sort((a, b) => b.localeCompare(a));
  if (!trendYears.includes(trendYearValue)) trendYearValue = "";
  const trendYearOptions = `<option value="">All years</option>${trendYears.map((year) =>
    `<option value="${year}"${year === trendYearValue ? " selected" : ""}>${year}</option>`,
  ).join("")}`;
  const trendCounts = new Map(availableTrendEntries);
  const trendEntries: Array<[string, number]> = [];
  const entriesForTrend = trendYearValue
    ? availableTrendEntries.filter(([month]) => month.startsWith(`${trendYearValue}-`))
    : availableTrendEntries;
  if (trendYearValue) {
    for (let month = 1; month <= 12; month += 1) {
      const monthKey = `${trendYearValue}-${String(month).padStart(2, "0")}`;
      trendEntries.push([monthKey, trendCounts.get(monthKey) ?? 0]);
    }
  } else if (entriesForTrend.length) {
    const [firstYear, firstMonth] = entriesForTrend[0]![0].split("-").map(Number);
    const [lastYear, lastMonth] = entriesForTrend[entriesForTrend.length - 1]![0].split("-").map(Number);
    const firstMonthIndex = firstYear! * 12 + firstMonth! - 1;
    const lastMonthIndex = lastYear! * 12 + lastMonth! - 1;
    const startMonthIndex = Math.max(firstMonthIndex, lastMonthIndex - 11);
    for (let monthIndex = startMonthIndex; monthIndex <= lastMonthIndex; monthIndex += 1) {
      const year = Math.floor(monthIndex / 12);
      const month = monthIndex % 12 + 1;
      const monthKey = `${year}-${String(month).padStart(2, "0")}`;
      trendEntries.push([monthKey, trendCounts.get(monthKey) ?? 0]);
    }
  }
  const trendMaxValue = Math.max(1, ...trendEntries.map(([, count]) => count));
  const roughTrendStep = trendMaxValue / 4;
  const trendStepMagnitude = 10 ** Math.floor(Math.log10(roughTrendStep));
  const normalizedTrendStep = roughTrendStep / trendStepMagnitude;
  const niceTrendStep = Math.max(1, (
    normalizedTrendStep <= 1 ? 1
      : normalizedTrendStep <= 2 ? 2
        : normalizedTrendStep <= 5 ? 5 : 10
  ) * trendStepMagnitude);
  const trendAxisMax = Math.ceil(trendMaxValue / niceTrendStep) * niceTrendStep;
  const trendChartWidth = 760;
  const trendChartHeight = 280;
  const trendPlot = { left: 58, right: 18, top: 16, bottom: 232 };
  const trendPlotWidth = trendChartWidth - trendPlot.left - trendPlot.right;
  const trendPlotHeight = trendPlot.bottom - trendPlot.top;
  const trendPoints = trendEntries.map(([month, count], index) => ({
    month,
    count,
    x: trendEntries.length === 1
      ? trendPlot.left + trendPlotWidth / 2
      : trendPlot.left + index / (trendEntries.length - 1) * trendPlotWidth,
    y: trendPlot.bottom - count / trendAxisMax * trendPlotHeight,
  }));
  const trendLinePath = trendPoints.map(({ x, y }, index) =>
    `${index === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`,
  ).join(" ");
  const trendAreaPath = trendPoints.length > 1
    ? `${trendLinePath} L${trendPoints[trendPoints.length - 1]!.x.toFixed(1)},${trendPlot.bottom} L${trendPoints[0]!.x.toFixed(1)},${trendPlot.bottom} Z`
    : "";
  const trendGridHtml = Array.from(
    { length: Math.floor(trendAxisMax / niceTrendStep) + 1 },
    (_, index) => {
      const value = index * niceTrendStep;
      const y = trendPlot.bottom - value / trendAxisMax * trendPlotHeight;
      return `<g class="trend-grid-tick">
        <line x1="${trendPlot.left}" y1="${y.toFixed(1)}" x2="${trendChartWidth - trendPlot.right}" y2="${y.toFixed(1)}"></line>
        <text x="${trendPlot.left - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end">${escapeHtml(numberFormat.format(value))}</text>
      </g>`;
    },
  ).join("");
  const trendLabelIndexes = new Set(
    trendPoints.length <= 6
      ? trendPoints.map((_, index) => index)
      : Array.from({ length: 6 }, (_, index) => Math.round(index * (trendPoints.length - 1) / 5)),
  );
  const trendMonthLabel = (month: string): string => {
    const [year, monthNumber] = month.split("-").map(Number);
    return new Date(Date.UTC(year!, monthNumber! - 1, 1))
      .toLocaleDateString(undefined, { month: "short", year: "2-digit", timeZone: "UTC" });
  };
  const trendLabelsHtml = trendPoints
    .filter((_, index) => trendLabelIndexes.has(index))
    .map(({ month, x }) => `<text class="trend-x-label" x="${x.toFixed(1)}" y="${trendChartHeight - 10}" text-anchor="middle">${escapeHtml(trendMonthLabel(month))}</text>`)
    .join("");
  const trendPointHtml = trendPoints.map(({ month, count, x, y }) =>
    `<circle class="trend-point" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4">
      <title>${escapeHtml(trendMonthLabel(month))}: ${escapeHtml(numberFormat.format(count))} records</title>
    </circle>`,
  ).join("");
  const trendHtml = trendPoints.length
    ? `<div class="trend-chart">
        <svg class="trend-svg" viewBox="0 0 ${trendChartWidth} ${trendChartHeight}" role="img" aria-label="Monthly records created trend, ${trendPoints.length} months">
          ${trendGridHtml}
          <text class="trend-axis-title" transform="translate(15 ${(trendPlot.top + trendPlot.bottom) / 2}) rotate(-90)" text-anchor="middle">Records</text>
          ${trendAreaPath ? `<path class="trend-area" d="${trendAreaPath}"></path>` : ""}
          <path class="trend-line" d="${trendLinePath}"></path>
          ${trendPointHtml}
          ${trendLabelsHtml}
        </svg>
      </div>`
    : `<p class="chart-empty">No valid date_created values were detected.</p>`;
  const cropCountEntries = Object.entries(domainSummary.cropCountByName ?? {})
    .sort(([, countA], [, countB]) => countB - countA);
  const maxCropCount = Math.max(1, ...cropCountEntries.map(([, count]) => count));
  const cropCountPageCount = Math.max(1, Math.ceil(cropCountEntries.length / chartPageSize));
  cropCountPage = Math.min(cropCountPage, cropCountPageCount);
  const visibleCropCountEntries = cropCountEntries.slice(
    (cropCountPage - 1) * chartPageSize,
    cropCountPage * chartPageSize,
  );
  const cropCountRowsHtml = cropCountEntries.length
    ? visibleCropCountEntries.map(([cropName, count]) => `<div class="chart-row">
        <span class="chart-label" title="${escapeHtml(cropName)}">${escapeHtml(cropName)}</span>
        <div class="chart-track" role="img" aria-label="${escapeHtml(cropName)} record count ${numberFormat.format(count)}">
          <span class="chart-filled crop-count-bar" style="width:${count / maxCropCount * 100}%"></span>
        </div>
        <strong>${numberFormat.format(count)}</strong>
      </div>`).join("")
    : `<p class="chart-empty">No cropname values were detected for the selected location.</p>`;
  const cropCountPaginationHtml = chartPaginationHtml("crop-count", cropCountEntries.length, cropCountPage);
  const commodityCounts: Record<CommodityGroup, number> = {
    Rice: 0,
    Corn: 0,
    "High Value Crops": 0,
    Livestock: 0,
    Poultry: 0,
  };
  for (const [cropName, count] of cropCountEntries) {
    const category = classifyCommodity(cropName);
    commodityCounts[category] += count;
  }
  const maxCommodityCount = Math.max(1, ...commodityGroups.map((group) => commodityCounts[group]));
  const commodityCountHtml = commodityGroups.map((group) => {
    const count = commodityCounts[group];
    const categoryClass = group.toLowerCase().replace(/[^a-z]+/g, "-");
    return `<div class="chart-row">
      <span class="chart-label">${escapeHtml(group)}</span>
      <div class="chart-track" role="img" aria-label="${escapeHtml(group)} record count ${numberFormat.format(count)}">
        <span class="chart-filled commodity-${categoryClass}" style="width:${count / maxCommodityCount * 100}%"></span>
      </div>
      <strong>${numberFormat.format(count)}</strong>
    </div>`;
  }).join("");
  const cropAreaEntries = Object.entries(domainSummary.cropAreaByName ?? {})
    .sort(([, areaA], [, areaB]) => areaB - areaA);
  const maxCropArea = Math.max(0, ...cropAreaEntries.map(([, area]) => Math.abs(area))) || 1;
  const cropAreaPageCount = Math.max(1, Math.ceil(cropAreaEntries.length / chartPageSize));
  cropAreaPage = Math.min(cropAreaPage, cropAreaPageCount);
  const visibleCropAreaEntries = cropAreaEntries.slice(
    (cropAreaPage - 1) * chartPageSize,
    cropAreaPage * chartPageSize,
  );
  const cropAreaRowsHtml = cropAreaEntries.length
    ? visibleCropAreaEntries.map(([cropName, area]) => `<div class="chart-row">
        <span class="chart-label" title="${escapeHtml(cropName)}">${escapeHtml(cropName)}</span>
        <div class="chart-track" role="img" aria-label="${escapeHtml(cropName)} total area ${numberFormat.format(area)} hectares">
          <span class="chart-filled crop-area-bar" style="width:${Math.abs(area) / maxCropArea * 100}%"></span>
        </div>
        <strong>${numberFormat.format(area)}</strong>
      </div>`).join("")
    : `<p class="chart-empty">No numeric crop_area values were detected for the selected location.</p>`;
  const cropAreaPaginationHtml = chartPaginationHtml("crop-area", cropAreaEntries.length, cropAreaPage);
  const agencyCountEntries = Object.entries(domainSummary.agencyCountByName ?? {})
    .sort(([, countA], [, countB]) => countB - countA);
  const agencyPageCount = Math.max(1, Math.ceil(agencyCountEntries.length / chartPageSize));
  agencyPage = Math.min(agencyPage, agencyPageCount);
  const visibleAgencyEntries = agencyCountEntries.slice(
    (agencyPage - 1) * chartPageSize,
    agencyPage * chartPageSize,
  );
  const maxAgencyCount = Math.max(1, ...agencyCountEntries.map(([, count]) => count));
  const agencyEmptyMessage = !domain
    ? "This saved report predates agency statistics. Re-upload to generate this chart."
    : !domain.columns.agency
      ? "No agency column was detected. Include an agency or agency_name column and re-upload."
      : "No agency values were found for the selected location.";
  const agencyRowsHtml = agencyCountEntries.length
    ? visibleAgencyEntries.map(([agency, count]) => `<div class="chart-row">
        <span class="chart-label" title="${escapeHtml(agency)}">${escapeHtml(agency)}</span>
        <div class="chart-track" role="img" aria-label="${escapeHtml(agency)} record count ${numberFormat.format(count)}">
          <span class="chart-filled agency-count-bar" style="width:${count / maxAgencyCount * 100}%"></span>
        </div>
        <strong>${numberFormat.format(count)}</strong>
      </div>`).join("")
    : `<p class="chart-empty">${escapeHtml(agencyEmptyMessage)}</p>`;
  const agencyPaginationHtml = chartPaginationHtml("agency", agencyCountEntries.length, agencyPage);
  const registrationStatsAvailable = Boolean(domain?.columns.rsbsaNo && domainSummary.uniqueRsbsaRegistrations !== undefined);
  const uniqueRegistrationCount = registrationStatsAvailable && domainSummary.uniqueRsbsaRegistrations !== undefined
    ? numberFormat.format(domainSummary.uniqueRsbsaRegistrations)
    : "—";
  const validBirthDateCount = registrationStatsAvailable && domainSummary.farmersWithValidBirthDates !== undefined
    ? numberFormat.format(domainSummary.farmersWithValidBirthDates)
    : "—";
  const uniqueAverageAge = registrationStatsAvailable
    && domainSummary.uniqueFarmerAgeCount
    && domainSummary.uniqueFarmerAgeSum !== undefined
    ? numberFormat.format(domainSummary.uniqueFarmerAgeSum / domainSummary.uniqueFarmerAgeCount)
    : "—";
  const genderEntries = Object.entries(domainSummary.genderCountBySex ?? {})
    .sort(([, countA], [, countB]) => countB - countA);
  const genderTotal = genderEntries.reduce((total, [, count]) => total + count, 0);
  const hasGenderChart = Boolean(domain?.columns.rsbsaNo && domain.columns.sex && genderEntries.length);
  const genderChartMessage = !domain
    ? "This saved report predates demographic summaries. Re-upload to generate these charts."
    : !domain.columns.rsbsaNo
      ? "RSBSA_NO is required to count each registration only once."
      : !domain.columns.sex
        ? "No sex or gender column was detected."
        : !domainSummary.genderCountBySex
          ? "Re-upload this saved report to calculate gender counts."
          : "No registered farmers were found for the selected location.";
  const maxGenderCount = Math.max(1, ...genderEntries.map(([, count]) => count));
  const genderBarHtml = genderEntries.map(([gender, count], index) => {
    const color = demographicColors[index % demographicColors.length]!; 
    return `<div class="chart-row">
      <span class="chart-label" title="${escapeHtml(gender)}">${escapeHtml(gender)}</span>
      <div class="chart-track" role="img" aria-label="${escapeHtml(gender)}: ${numberFormat.format(count)} registrations">
        <span class="chart-filled gender-count-bar" style="width:${count / maxGenderCount * 100}%;background:${color}"></span>
      </div>
      <strong>${numberFormat.format(count)}</strong>
    </div>`;
  }).join("");
  let genderPieCumulative = 0;
  const genderPieSlices = genderEntries.map(([gender, count], index) => {
    const color = demographicColors[index % demographicColors.length]!;
    const startAngle = genderPieCumulative / genderTotal * 360 - 90;
    genderPieCumulative += count;
    const endAngle = genderPieCumulative / genderTotal * 360 - 90;
    if (count === genderTotal) {
      return `<circle cx="110" cy="110" r="100" fill="${color}"><title>${escapeHtml(gender)}: ${numberFormat.format(count)} registrations</title></circle>`;
    }
    const startX = 110 + 100 * Math.cos(startAngle * Math.PI / 180);
    const startY = 110 + 100 * Math.sin(startAngle * Math.PI / 180);
    const endX = 110 + 100 * Math.cos(endAngle * Math.PI / 180);
    const endY = 110 + 100 * Math.sin(endAngle * Math.PI / 180);
    const largeArc = endAngle - startAngle > 180 ? 1 : 0;
    return `<path d="M110 110 L${startX.toFixed(2)} ${startY.toFixed(2)} A100 100 0 ${largeArc} 1 ${endX.toFixed(2)} ${endY.toFixed(2)} Z" fill="${color}" stroke="#fff" stroke-width="2">
      <title>${escapeHtml(gender)}: ${numberFormat.format(count)} registrations</title>
    </path>`;
  }).join("");
  const genderLegendHtml = genderEntries.map(([gender, count], index) => {
    const color = demographicColors[index % demographicColors.length]!;
    const percentage = genderTotal ? count / genderTotal * 100 : 0;
    return `<li><span class="gender-legend-swatch" style="background:${color}"></span><span class="gender-legend-name">${escapeHtml(gender)}</span><strong>${numberFormat.format(count)}</strong><small>${numberFormat.format(percentage)}%</small></li>`;
  }).join("");
  const genderPieHtml = `<div class="gender-pie-layout">
      <svg class="gender-pie" viewBox="0 0 220 220" role="img" aria-label="Gender distribution among ${numberFormat.format(genderTotal)} unique registrations">
        ${genderPieSlices}
      </svg>
      <ul class="gender-legend">${genderLegendHtml}</ul>
    </div>`;
  const ageBandCounts = domainSummary.farmerAgeByBand ?? {};
  const ageBandTotal = farmerAgeBands.reduce((total, band) => total + (ageBandCounts[band] ?? 0), 0);
  const maxAgeBandCount = Math.max(1, ...farmerAgeBands.map((band) => ageBandCounts[band] ?? 0));
  const ageBandMessage = !domain
    ? "This saved report predates DOB summaries. Re-upload to generate age brackets."
    : !domain.columns.rsbsaNo
      ? "RSBSA_NO is required to count each registration only once."
      : !domain.columns.dateOfBirth
        ? "No date-of-birth column was detected."
        : !domainSummary.farmerAgeByBand
          ? "Re-upload this saved report to calculate age brackets."
          : "No valid birth dates were found for the selected location.";
  const ageBandHtml = ageBandTotal
    ? farmerAgeBands.map((band) => {
        const count = ageBandCounts[band] ?? 0;
        return `<div class="chart-row">
          <span class="chart-label">${escapeHtml(band)}</span>
          <div class="chart-track" role="img" aria-label="${escapeHtml(band)}: ${numberFormat.format(count)} registrations">
            <span class="chart-filled age-band-bar" style="width:${count / maxAgeBandCount * 100}%"></span>
          </div>
          <strong>${numberFormat.format(count)}</strong>
        </div>`;
      }).join("")
    : `<p class="chart-empty">${escapeHtml(ageBandMessage)}</p>`;
  const declaredCropRecordCount = registrationStatsAvailable && domainSummary.totalDeclaredCropRecords !== undefined
    ? numberFormat.format(domainSummary.totalDeclaredCropRecords)
    : "—";
  const farmerRegistrations = domain?.registrations ?? [];
  const registrationScopeLabel = currentUser?.level === "municipal"
    ? `${currentUser.province} · ${currentUser.municipality}`
    : currentUser?.level === "provincial"
      ? currentUser.province
      : "all report locations";
  const registrationListAvailable = Boolean(
    domain?.registrationListShared !== false && domain?.columns.rsbsaNo && domain?.registrations,
  );
  const registrationSexes = [...new Set(farmerRegistrations.map((registration) => registration.sex).filter(
    (sex): sex is string => sex !== null,
  ))].sort((a, b) => a.localeCompare(b));
  const registrationCrops = [...new Set(farmerRegistrations.flatMap((registration) => registration.crops))]
    .sort((a, b) => a.localeCompare(b));
  if (!registrationSexes.includes(registrationSexValue)) registrationSexValue = "";
  if (!registrationCrops.includes(registrationCropValue)) registrationCropValue = "";
  const registrationListMessage = domain?.registrationListShared === false
    ? "This saved report predates location-scoped farmer lists. A Regional user must re-upload the spreadsheet to generate them."
    : !domain?.columns.rsbsaNo
      ? "The RSBSA_NO column was not detected, so registrations cannot be consolidated."
      : !domain.registrations
        ? "This saved report predates the unique farmer list. Re-upload the spreadsheet to generate it."
        : "No registrations with a valid RSBSA_NO were found.";
  const registrationTableHtml = registrationListAvailable
    ? `<div class="registration-tools">
        <label class="registration-search-label">Search<input id="registration-search" type="search" value="${escapeHtml(registrationSearchValue)}" placeholder="RSBSA number, farmer, crop…" /></label>
        <label>Sex<select id="registration-sex-filter">${makeOptions(registrationSexes, registrationSexValue, "sexes")}</select></label>
        <label>Crop<select id="registration-crop-filter">${makeOptions(registrationCrops, registrationCropValue, "crops")}</select></label>
        <button id="export-registrations" class="button secondary" type="button">Export all matching CSV</button>
      </div>
      <div class="table-wrap registration-table-wrap">
        <table class="registration-table">
          <thead><tr><th>RSBSA Number</th><th>Farmer’s Full Name</th><th>Sex</th><th>Date of Birth</th><th>Age</th><th>Province</th><th>Municipality</th><th>Barangay</th><th>All Declared Crops</th></tr></thead>
          <tbody id="registration-table-body"></tbody>
        </table>
      </div>
      <div class="registration-pagination"><span id="registration-result-count" aria-live="polite"></span><div><button id="registration-previous" class="button secondary" type="button">Previous</button><span id="registration-page-label"></span><button id="registration-next" class="button secondary" type="button">Next</button></div></div>`
    : `<div class="empty-preview">${escapeHtml(registrationListMessage)}</div>`;

  target.innerHTML = `
    <div class="bi-report-layout${isPublic ? " public-report-layout" : ""}">
      <nav class="bi-report-nav" aria-label="Report sections">
        <span class="bi-nav-heading">REPORT</span>
        <a href="#report-overview">Overview</a>
        <a href="#report-filters">Location filters</a>
        <a href="#unique-registrations">Unique farmers</a>
        <a href="#report-visuals">Visuals</a>
        <a href="#report-preview">Data preview</a>
      </nav>
      <div class="bi-report-canvas">
        <div id="report-overview" class="bi-report-heading">
          <div><span class="eyebrow">SHEET INSIGHT · ANALYTICS</span><h2>${escapeHtml(data.fileName)}</h2><p class="muted">Worksheet: ${escapeHtml(data.sheetName)} · ${isPublic ? "Public read-only view" : "Shared report"}</p></div>
          ${canUpload ? '<button id="new-file" class="button secondary" type="button">Analyze another file</button>' : ""}
        </div>
        <section id="report-filters" class="bi-section filter-section">
          <div class="bi-card-heading"><span>INTERACTIVE FILTERS</span><h3>Location</h3></div>
          <div class="filter-grid">
            <label>Province<select id="province-filter"${domain?.columns.province && currentUser?.level === "regional" ? "" : " disabled"}>${makeOptions(domain?.locations.map((item) => item.province) ?? [], province, "provinces")}</select></label>
            <label>Municipality<select id="municipality-filter"${province && domain?.columns.municipality && currentUser?.level !== "municipal" ? "" : " disabled"}>${makeOptions(municipalityOptions.map((item) => item.municipality), municipality, "municipalities")}</select></label>
            <label>Barangay<select id="barangay-filter"${municipality && domain?.columns.barangay ? "" : " disabled"}>${makeOptions(barangayOptions, barangay, "barangays")}</select></label>
            <button id="clear-filters" class="button secondary" type="button"${hasClearableFilters ? "" : " disabled"}>Clear filters</button>
          </div>
          <div class="active-filter-summary" aria-live="polite"><span>Current scope</span><div>${selectedLocationHtml}</div></div>
          <p class="filter-note">Selections update matching rows, registration summaries, gender and age charts, the farmer list, agency counts, agricultural statistics, monthly trends, crop counts, and crop-area totals.</p>
          ${domainNotice}
          <div class="detected-fields">${detectedColumns}</div>
        </section>
        <div class="stat-grid domain-kpis">
          <article class="stat-card"><span title="Number of rows where farmer status is Yes; people are not deduplicated.">Farmers</span><strong>${numberFormat.format(domainSummary.farmersYes)}</strong><small>RSBSA Registered</small></article>
          <article class="stat-card"><span title="Number of rows where fisherfolk status is Yes; people are not deduplicated.">Fisherfolk</span><strong>${numberFormat.format(domainSummary.fisherfolkYes)}</strong><small></small></article>
          <article class="stat-card"><span title="Number of rows where farmworker status is Yes; people are not deduplicated.">Farmworkers</span><strong>${numberFormat.format(domainSummary.farmworkersYes)}</strong><small></small></article>
        </div>
        <section id="unique-registrations" class="bi-section registration-section">
          <div class="bi-card-heading"><span>REGISTRATION REPORT</span><h3>f</h3><p class="chart-description">One row per distinct RSBSA_NO within ${escapeHtml(registrationScopeLabel)}; source crop-level records remain unchanged.</p></div>
          <div class="stat-grid registration-kpis">
            <article class="stat-card"><span>Total  RSBSA Registered</span><strong>${uniqueRegistrationCount}</strong><small>distinct non-empty RSBSA_NO values</small></article>
            <article class="stat-card"><span>Total Farmers with Valid Birth Dates</span><strong>${validBirthDateCount}</strong><small>unique registrations with valid DOB</small></article>
            <article class="stat-card"><span>Average Age of Farmers</span><strong>${uniqueAverageAge}</strong><small>calculated from valid DOBs, once per RSBSA_NO</small></article>
            <article class="stat-card"><span>Total Declared Crop Records</span><strong>${declaredCropRecordCount}</strong><small>source rows with a non-empty crop name</small></article>
          </div>
          <p id="registration-action-status" class="status" role="status" aria-live="polite"></p>
          ${registrationListAvailable
            ? `<p class="registration-help">Your account is restricted to ${escapeHtml(registrationScopeLabel)}. Use search, or choose sex and crop to narrow the list. CSV export includes all matching registrations, not just the current page.</p>${registrationTableHtml}`
            : `<div class="empty-preview">${escapeHtml(registrationListMessage)}</div>`}
        </section>
        <div id="report-visuals" class="bi-chart-grid">
          <section class="bi-chart-card">
            <div class="trend-heading">
              <div class="bi-card-heading"><span>REGISTRATION TREND</span><h3>Encoded per month</h3><p class="chart-description">${trendYearValue ? `${escapeHtml(trendYearValue)} calendar year` : "Latest available months"} · missing months shown as zero</p></div>
              <label class="trend-year-filter">Year<select id="trend-year-filter"${trendYears.length ? "" : " disabled"}>${trendYearOptions}</select></label>
            </div>
            <div class="trend-chart">${trendHtml}</div>
          </section>
          <section class="bi-chart-card"><div class="bi-card-heading"><span>CROP RECORDS</span><h3>Count by crop name</h3><p class="chart-description">Rows with a non-empty crop name</p></div><div class="completeness-chart">${cropCountRowsHtml}</div>${cropCountPaginationHtml}</section>
          <section class="bi-chart-card"><div class="bi-card-heading"><span>COMMODITY GROUPS</span><h3>Records by commodity group</h3><p class="chart-description">Crop-name keywords; other crop names are grouped as High Value Crops</p></div><div class="completeness-chart">${commodityCountHtml}</div></section>
          <section class="bi-chart-card"><div class="bi-card-heading"><span>CROP AREA · HECTARES</span><h3>Total area by crop</h3></div><div class="completeness-chart">${cropAreaRowsHtml}</div>${cropAreaPaginationHtml}</section>
          <section class="bi-chart-card demographics-chart-card">
            <div class="bi-card-heading"><span>DEMOGRAPHICS</span><h3>Gender and age profile</h3><p class="chart-description">Gender counts use unique RSBSA_NO registrations; age statistics use valid birth dates.</p></div>
            <div class="demographics-grid">
              <div class="demographic-panel">
                <h4>Registrations by gender</h4>
                ${hasGenderChart
                  ? `<div class="gender-chart-grid">
                      <div class="demographic-chart-block"><span class="demographic-chart-label">Bar chart</span><div class="demographic-bar-list">${genderBarHtml}</div></div>
                      <div class="demographic-chart-block"><span class="demographic-chart-label">Pie chart</span>${genderPieHtml}</div>
                    </div>`
                  : `<p class="chart-empty">${escapeHtml(genderChartMessage)}</p>`}
              </div>
              <div class="demographic-panel">
                <div class="age-average-card"><span>Average age</span><strong>${uniqueAverageAge}</strong><small>From ${validBirthDateCount} unique registrations with valid DOBs</small></div>
                <h4>Farmers by age bracket</h4>
                <p class="demographic-note">Each valid DOB contributes once per RSBSA_NO.</p>
                <div class="demographic-bar-list">${ageBandHtml}</div>
              </div>
            </div>
          </section>
          <section class="bi-chart-card agency-chart-card"><div class="bi-card-heading"><span>AGENCY RECORDS</span><h3>Records by agency</h3><p class="chart-description">Record counts from the detected agency field</p></div><div class="completeness-chart">${agencyRowsHtml}</div>${agencyPaginationHtml}</section>
        </div>
        <section id="report-preview" class="bi-section"><div class="bi-card-heading"><span>DATA</span><h3>${isPublic ? "Shared data preview" : `First ${numberFormat.format(data.preview.length)} rows`}</h3></div>${previewHtml}<p class="preview-note">${isPublic ? previewColumns.length ? "Only the selected fields are included in this public preview." : "The report owner chose not to share row-preview fields." : "Only the first eight rows are included in this report."}</p></section>
      </div>
    </div>`;
  target.classList.remove("hidden");
  if (canUpload && target === results) target.querySelector<HTMLButtonElement>("#new-file")?.addEventListener("click", () => {
    form.reset();
    fileNameLabel.textContent = "Choose a file or drag it here";
    results.classList.add("hidden");
    statusMessage.textContent = "";
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
  if (registrationListAvailable) {
    const getFilteredRegistrationRows = (): FarmerRegistration[] => {
      const query = registrationSearchValue.trim().toLocaleLowerCase();
      return farmerRegistrations.filter((registration) => {
        if (province && registration.province !== province) return false;
        if (municipality && registration.municipality !== municipality) return false;
        if (barangay && registration.barangay !== barangay) return false;
        if (registrationSexValue && registration.sex !== registrationSexValue) return false;
        if (registrationCropValue && !registration.crops.includes(registrationCropValue)) return false;
        if (!query) return true;
        const searchable = [
          registration.rsbsaNo,
          registration.farmerName,
          registration.sex,
          registration.dateOfBirth,
          registration.age,
          registration.province,
          registration.municipality,
          registration.barangay,
          registration.crops.join(" "),
          
        ].join(" ").toLocaleLowerCase();
        return searchable.includes(query);
      });
    };
    const renderRegistrationTable = (): void => {
      const tableBody = target.querySelector<HTMLTableSectionElement>("#registration-table-body");
      if (!tableBody) return;
      const filtered = getFilteredRegistrationRows();
      const pageSize = 50;
      const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
      registrationPage = Math.min(registrationPage, pageCount);
      const startIndex = filtered.length ? (registrationPage - 1) * pageSize : 0;
      const pageRows = filtered.slice(startIndex, startIndex + pageSize);
      tableBody.innerHTML = pageRows.length
        ? pageRows.map((registration) => `<tr>
            <td>${escapeHtml(registration.rsbsaNo)}</td>
            <td>${escapeHtml(registration.farmerName ?? "—")}</td>
            <td>${escapeHtml(registration.sex ?? "—")}</td>
            <td>${escapeHtml(registration.dateOfBirth ?? "—")}</td>
            <td>${registration.age === null ? "—" : numberFormat.format(registration.age)}</td>
            <td>${escapeHtml(registration.province ?? "—")}</td>
            <td>${escapeHtml(registration.municipality ?? "—")}</td>
            <td>${escapeHtml(registration.barangay ?? "—")}</td>
            <td>${escapeHtml(registration.crops.join(", ") || "—")}</td>
          </tr>`).join("")
        : `<tr><td colspan="9" class="registration-empty-cell">No registrations match these filters.</td></tr>`;
      const firstDisplayed = filtered.length ? startIndex + 1 : 0;
      const lastDisplayed = Math.min(startIndex + pageSize, filtered.length);
      target.querySelector<HTMLElement>("#registration-result-count")!.textContent =
        `Showing ${numberFormat.format(firstDisplayed)}–${numberFormat.format(lastDisplayed)} of ${numberFormat.format(filtered.length)} registrations`;
      target.querySelector<HTMLElement>("#registration-page-label")!.textContent =
        `Page ${numberFormat.format(registrationPage)} of ${numberFormat.format(pageCount)}`;
      target.querySelector<HTMLButtonElement>("#registration-previous")!.disabled = registrationPage <= 1;
      target.querySelector<HTMLButtonElement>("#registration-next")!.disabled = registrationPage >= pageCount;
      target.querySelector<HTMLButtonElement>("#export-registrations")!.disabled = filtered.length === 0;
    };
    const searchInput = target.querySelector<HTMLInputElement>("#registration-search")!;
    const sexFilter = target.querySelector<HTMLSelectElement>("#registration-sex-filter")!;
    const cropFilter = target.querySelector<HTMLSelectElement>("#registration-crop-filter")!;
    searchInput.addEventListener("input", () => {
      registrationSearchValue = searchInput.value;
      registrationPage = 1;
      renderRegistrationTable();
      window.clearTimeout(registrationSearchAuditTimer);
      registrationSearchAuditTimer = window.setTimeout(
        () => trackAuditEvent("registration_search_used"),
        500,
      );
    });
    sexFilter.addEventListener("change", () => {
      registrationSexValue = sexFilter.value;
      registrationPage = 1;
      renderRegistrationTable();
      trackAuditEvent("registration_filter_changed");
    });
    cropFilter.addEventListener("change", () => {
      registrationCropValue = cropFilter.value;
      registrationPage = 1;
      renderRegistrationTable();
      trackAuditEvent("registration_filter_changed");
    });
    target.querySelector<HTMLButtonElement>("#registration-previous")!.addEventListener("click", () => {
      registrationPage = Math.max(1, registrationPage - 1);
      renderRegistrationTable();
      trackAuditEvent("registration_page_changed");
    });
    target.querySelector<HTMLButtonElement>("#registration-next")!.addEventListener("click", () => {
      registrationPage += 1;
      renderRegistrationTable();
      trackAuditEvent("registration_page_changed");
    });
    target.querySelector<HTMLButtonElement>("#export-registrations")!.addEventListener("click", async () => {
      const registrations = getFilteredRegistrationRows();
      const actionStatus = target.querySelector<HTMLElement>("#registration-action-status")!;
      actionStatus.textContent = "";
      actionStatus.className = "status";
      try {
        await sendAuditEvent("registration_exported", registrations.length);
        downloadRegistrationCsv(registrations);
        actionStatus.textContent = "CSV exported and activity recorded.";
      } catch (error) {
        actionStatus.textContent = error instanceof Error ? error.message : "The CSV export could not be recorded.";
        actionStatus.className = "status error";
      }
    });
    target.querySelector(".registration-table-wrap")?.addEventListener("copy", () => {
      if (window.getSelection()?.toString()) trackAuditEvent("registration_copied");
    });
    renderRegistrationTable();
  }
  target.querySelector<HTMLButtonElement>("#crop-count-previous")?.addEventListener("click", () => {
    cropCountPage = Math.max(1, cropCountPage - 1);
    trackAuditEvent("chart_page_changed");
    renderResults(data, canUpload, target, isPublic, filters, false);
  });
  target.querySelector<HTMLButtonElement>("#crop-count-next")?.addEventListener("click", () => {
    cropCountPage = Math.min(cropCountPageCount, cropCountPage + 1);
    trackAuditEvent("chart_page_changed");
    renderResults(data, canUpload, target, isPublic, filters, false);
  });
  target.querySelector<HTMLButtonElement>("#crop-area-previous")?.addEventListener("click", () => {
    cropAreaPage = Math.max(1, cropAreaPage - 1);
    trackAuditEvent("chart_page_changed");
    renderResults(data, canUpload, target, isPublic, filters, false);
  });
  target.querySelector<HTMLButtonElement>("#crop-area-next")?.addEventListener("click", () => {
    cropAreaPage = Math.min(cropAreaPageCount, cropAreaPage + 1);
    trackAuditEvent("chart_page_changed");
    renderResults(data, canUpload, target, isPublic, filters, false);
  });
  target.querySelector<HTMLButtonElement>("#agency-previous")?.addEventListener("click", () => {
    agencyPage = Math.max(1, agencyPage - 1);
    trackAuditEvent("chart_page_changed");
    renderResults(data, canUpload, target, isPublic, filters, false);
  });
  target.querySelector<HTMLButtonElement>("#agency-next")?.addEventListener("click", () => {
    agencyPage = Math.min(agencyPageCount, agencyPage + 1);
    trackAuditEvent("chart_page_changed");
    renderResults(data, canUpload, target, isPublic, filters, false);
  });
  target.querySelector<HTMLSelectElement>("#trend-year-filter")?.addEventListener("change", (event) => {
    trendYearValue = (event.target as HTMLSelectElement).value;
    trackAuditEvent("trend_year_filter_changed");
    renderResults(data, canUpload, target, isPublic, filters, false);
  });
  target.querySelector<HTMLSelectElement>("#province-filter")?.addEventListener("change", (event) => {
    cropCountPage = 1;
    cropAreaPage = 1;
    agencyPage = 1;
    trackAuditEvent("location_filter_changed");
    renderResults(data, canUpload, target, isPublic, { province: (event.target as HTMLSelectElement).value }, false);
  });
  target.querySelector<HTMLSelectElement>("#municipality-filter")?.addEventListener("change", (event) => {
    cropCountPage = 1;
    cropAreaPage = 1;
    agencyPage = 1;
    trackAuditEvent("location_filter_changed");
    renderResults(data, canUpload, target, isPublic, {
      province,
      municipality: (event.target as HTMLSelectElement).value,
    }, false);
  });
  target.querySelector<HTMLSelectElement>("#barangay-filter")?.addEventListener("change", (event) => {
    cropCountPage = 1;
    cropAreaPage = 1;
    agencyPage = 1;
    trackAuditEvent("location_filter_changed");
    renderResults(data, canUpload, target, isPublic, {
      province,
      municipality,
      barangay: (event.target as HTMLSelectElement).value,
    }, false);
  });
  target.querySelector<HTMLButtonElement>("#clear-filters")?.addEventListener("click", () => {
    cropCountPage = 1;
    cropAreaPage = 1;
    agencyPage = 1;
    trackAuditEvent("location_filter_changed");
    renderResults(data, canUpload, target, isPublic, {}, false);
  });
  if (scrollToReport) target.scrollIntoView({ behavior: "smooth", block: "start" });
}

fileInput.addEventListener("change", () => setFile(fileInput.files?.[0]));
dropZone.addEventListener("dragover", (event) => {
  event.preventDefault();
  dropZone.classList.add("dragging");
});
dropZone.addEventListener("dragleave", () => dropZone.classList.remove("dragging"));
dropZone.addEventListener("drop", (event) => {
  event.preventDefault();
  dropZone.classList.remove("dragging");
  setFile(event.dataTransfer?.files[0]);
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const file = fileInput.files?.[0];
  if (!file) {
    statusMessage.textContent = "Choose a file before starting the analysis.";
    statusMessage.className = "status error";
    return;
  }
  submitButton.disabled = true;
  submitButton.innerHTML = '<span class="spinner"></span> Analyzing your data…';
  statusMessage.textContent = "";
  try {
    const formData = new FormData();
    formData.append("file", file);
    const response = await fetch("/api/analyze", { method: "POST", body: formData });
    const body = await response.json() as Analysis | { error?: string };
    if (!response.ok) throw new Error("error" in body && body.error ? body.error : "The file could not be analyzed.");
    cropCountPage = 1;
    cropAreaPage = 1;
    agencyPage = 1;
    renderResults(body as Analysis, true);
    await loadShareLink();
    await loadAuditLogs();
  } catch (error) {
    statusMessage.textContent = error instanceof Error ? error.message : "Something went wrong while analyzing this file.";
    statusMessage.className = "status error";
  } finally {
    submitButton.disabled = false;
    submitButton.innerHTML = "Analyze file <span aria-hidden=\"true\">→</span>";
  }
});

async function showPublicReport(token: string): Promise<void> {
  document.querySelector<HTMLElement>("#app-main")!.classList.add("hidden");
  loginPanel.classList.add("hidden");
  publicMain.classList.remove("hidden");
  privacyLabel.textContent = "Public dashboard · read-only";
  document.title = "Public report · Sheet Insight";
  try {
    const { analysis } = await apiJson<{ analysis: Analysis }>(
      `/api/public/report/${encodeURIComponent(token)}`,
    );
    renderResults(analysis, false, publicResults, true);
  } catch (error) {
    publicResults.innerHTML = `<div class="no-report"><h2>Report unavailable</h2><p class="muted">${escapeHtml(error instanceof Error ? error.message : "This public report could not be loaded.")}</p></div>`;
  }
}

const publicRoute = window.location.pathname.match(/^\/share\/([A-Za-z0-9_-]+)\/?$/);
if (publicRoute?.[1]) {
  void showPublicReport(publicRoute[1]);
} else {
  void apiJson<{ user: DashboardUser | null }>("/api/session")
    .then(async ({ user }) => {
      if (user) await showDashboard(user);
      else await showSignedOut();
    })
    .catch(() => showSignedOut());
}
