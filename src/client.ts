interface NumericSummary {
  min: number;
  max: number;
  mean: number;
  median: number;
}

interface ColumnAnalysis {
  name: string;
  kind: "number" | "date" | "boolean" | "text" | "empty";
  filled: number;
  missing: number;
  unique: number;
  numeric?: NumericSummary;
  topValues?: Array<{ value: string; count: number }>;
}

interface GeographicSummary {
  records: number;
  farmersYes: number;
  fisherfolkYes: number;
  farmworkersYes: number;
  farmerAgeSum: number;
  farmerAgeCount: number;
  duplicateRsbsaNumbers: number;
  extraDuplicateRows: number;
  monthlyTrend: Record<string, number>;
}

interface GeographicLocation {
  province: string;
  municipalities: Array<{ municipality: string; barangays: string[] }>;
}

interface DomainAnalytics {
  columns: Record<"farmer" | "fisherfolk" | "farmworker" | "rsbsaNo" | "age" | "dateCreated" | "province" | "municipality" | "barangay", string | null>;
  locations: GeographicLocation[];
  summaries: Record<string, GeographicSummary>;
}

interface Analysis {
  fileName: string;
  sheetName: string;
  rowCount: number;
  columns: ColumnAnalysis[];
  preview: Array<Record<string, string | number | boolean | null>>;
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
  role: "admin" | "user";
  createdAt: string;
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
const userStatus = document.querySelector<HTMLElement>("#user-status")!;
const userTableBody = document.querySelector<HTMLElement>("#user-table-body")!;
const heroDescription = document.querySelector<HTMLElement>("#hero-description")!;
const formatList = document.querySelector<HTMLElement>("#format-list")!;
const createShareButton = document.querySelector<HTMLButtonElement>("#create-share")!;
const copyShareButton = document.querySelector<HTMLButtonElement>("#copy-share")!;
const revokeShareButton = document.querySelector<HTMLButtonElement>("#revoke-share")!;
const shareUrlInput = document.querySelector<HTMLInputElement>("#share-url")!;
const shareStatus = document.querySelector<HTMLElement>("#share-status")!;
const publicMain = document.querySelector<HTMLElement>("#public-main")!;
const publicResults = document.querySelector<HTMLElement>("#public-results")!;
const privacyLabel = document.querySelector<HTMLElement>("#privacy-label")!;
let currentUser: DashboardUser | null = null;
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

async function apiJson<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, options);
  const body = await response.json() as T | { error?: string };
  if (!response.ok) throw new Error((body as { error?: string }).error ?? "The request could not be completed.");
  return body as T;
}

async function loadUsers(): Promise<void> {
  try {
    const users = await apiJson<DashboardUser[]>("/api/users");
    userTableBody.innerHTML = users.map((user) => `
      <tr>
        <td>${escapeHtml(user.username)}</td>
        <td><select class="role-select" data-user-id="${escapeHtml(user.id)}" aria-label="Role for ${escapeHtml(user.username)}">
          <option value="user"${user.role === "user" ? " selected" : ""}>User</option>
          <option value="admin"${user.role === "admin" ? " selected" : ""}>Admin</option>
        </select></td>
        <td>${escapeHtml(new Date(user.createdAt).toLocaleDateString())}</td>
        <td><button class="user-table-action" data-delete-user="${escapeHtml(user.id)}" type="button"${user.id === currentUser?.id ? " disabled" : ""}>Delete</button></td>
      </tr>`).join("");
  } catch (error) {
    userStatus.textContent = error instanceof Error ? error.message : "Users could not be loaded.";
    userStatus.className = "status error";
  }
}

async function loadShareLink(): Promise<void> {
  try {
    const share = await apiJson<{ reportAvailable: boolean; url: string | null }>("/api/share");
    createShareButton.disabled = !share.reportAvailable;
    createShareButton.textContent = share.url ? "Regenerate public link" : "Create public link";
    shareUrlInput.value = share.url ? new URL(share.url, window.location.origin).href : "";
    shareUrlInput.classList.toggle("hidden", !share.url);
    copyShareButton.classList.toggle("hidden", !share.url);
    revokeShareButton.classList.toggle("hidden", !share.url);
    shareStatus.textContent = share.url
      ? "Anyone with this link can view the current report, including its preview."
      : share.reportAvailable
        ? "No public link is active."
        : "Upload a spreadsheet before creating a link.";
    shareStatus.className = "status";
  } catch (error) {
    shareStatus.textContent = error instanceof Error ? error.message : "The public link settings could not be loaded.";
    shareStatus.className = "status error";
  }
}

async function loadReport(canUpload: boolean): Promise<void> {
  try {
    const { analysis } = await apiJson<{ analysis: Analysis | null }>("/api/report");
    if (analysis) {
      renderResults(analysis, canUpload);
      return;
    }
    results.innerHTML = `<div class="no-report"><h2>No shared report yet</h2><p class="muted">${canUpload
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
  userLabel.textContent = `${user.username} · ${user.role}`;

  const uploadCard = document.querySelector<HTMLElement>(".upload-card");
  if (user.role === "admin") {
    uploadCard?.classList.remove("hidden");
    adminPanel.classList.remove("hidden");
    heroDescription.textContent = "Upload an Excel or CSV file to refresh the shared report for your team.";
    formatList.innerHTML = "<span><b>✓</b> Excel files</span><span><b>✓</b> CSV files</span><span><b>✓</b> Shared analytics</span>";
    await loadUsers();
    await loadShareLink();
  } else {
    uploadCard?.classList.add("hidden");
    adminPanel.classList.add("hidden");
    heroDescription.textContent = "Explore the latest shared spreadsheet report, chart, and data analytics.";
    formatList.innerHTML = "<span><b>✓</b> Read-only access</span><span><b>✓</b> Shared graph</span><span><b>✓</b> Data preview</span>";
  }
  await loadReport(user.role === "admin");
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
    await apiJson<{ url: string }>("/api/share", { method: "POST" });
    await loadShareLink();
    shareStatus.textContent = "Public link created. Any previous link has been revoked.";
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
    shareStatus.textContent = "Public link copied.";
    shareStatus.className = "status";
  } catch {
    shareUrlInput.focus();
    shareUrlInput.select();
    shareStatus.textContent = "Select and copy the link above.";
    shareStatus.className = "status";
  }
});

revokeShareButton.addEventListener("click", async () => {
  revokeShareButton.disabled = true;
  try {
    await apiJson<{ success: boolean }>("/api/share", { method: "DELETE" });
    shareUrlInput.value = "";
    await loadShareLink();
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
  const username = document.querySelector<HTMLInputElement>("#new-user-name")!.value.trim();
  const password = document.querySelector<HTMLInputElement>("#new-user-password")!.value;
  const role = document.querySelector<HTMLSelectElement>("#new-user-role")!.value as "admin" | "user";
  userStatus.textContent = "";
  userStatus.className = "status";
  try {
    await apiJson<DashboardUser>("/api/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password, role }),
    });
    userForm.reset();
    userStatus.textContent = "User added.";
    userStatus.className = "status";
    await loadUsers();
  } catch (error) {
    userStatus.textContent = error instanceof Error ? error.message : "User could not be added.";
    userStatus.className = "status error";
  }
});

userTableBody.addEventListener("change", async (event) => {
  const select = event.target as HTMLSelectElement;
  if (!select.classList.contains("role-select")) return;
  try {
    await apiJson<DashboardUser>(`/api/users/${encodeURIComponent(select.dataset.userId ?? "")}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: select.value }),
    });
    userStatus.textContent = "Role updated.";
    userStatus.className = "status";
  } catch (error) {
    userStatus.textContent = error instanceof Error ? error.message : "Role could not be updated.";
    userStatus.className = "status error";
    await loadUsers();
  }
});

userTableBody.addEventListener("click", async (event) => {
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
  const columnsHtml = data.columns.map((column) => {
    const detail = column.numeric
      ? `<div class="detail-grid">
          <div><span>Average</span><strong>${numberFormat.format(column.numeric.mean)}</strong></div>
          <div><span>Median</span><strong>${numberFormat.format(column.numeric.median)}</strong></div>
          <div><span>Minimum</span><strong>${numberFormat.format(column.numeric.min)}</strong></div>
          <div><span>Maximum</span><strong>${numberFormat.format(column.numeric.max)}</strong></div>
        </div>`
      : column.topValues?.length
        ? `<div class="top-values">${column.topValues.map((item) =>
            `<div class="top-value"><span title="${escapeHtml(item.value)}">${escapeHtml(item.value)}</span><strong>${numberFormat.format(item.count)}</strong></div>`,
          ).join("")}</div>`
        : `<p class="muted small">${column.kind === "date" ? "Date values detected" : column.kind === "empty" ? "No values found" : "Boolean values detected"}</p>`;
    const missingPercent = data.rowCount ? (column.missing / data.rowCount) * 100 : 0;
    return `<article class="column-card">
      <div class="column-heading"><div><h3 title="${escapeHtml(column.name)}">${escapeHtml(column.name)}</h3><span class="type-badge ${column.kind}">${column.kind}</span></div><span class="unique">${numberFormat.format(column.unique)} unique</span></div>
      ${detail}
      <div class="missing-row"><span>Missing values</span><strong>${numberFormat.format(column.missing)} <small>(${numberFormat.format(missingPercent)}%)</small></strong></div>
      <div class="progress-track"><span style="width:${Math.min(missingPercent, 100)}%"></span></div>
    </article>`;
  }).join("");

  const previewHtml = data.preview.length
    ? `<div class="table-wrap"><table><thead><tr>${data.columns.map((column) => `<th>${escapeHtml(column.name)}</th>`).join("")}</tr></thead><tbody>${data.preview.map((row) =>
        `<tr>${data.columns.map((column) => `<td title="${escapeHtml(displayValue(row[column.name]))}">${escapeHtml(displayValue(row[column.name]))}</td>`).join("")}</tr>`,
      ).join("")}</tbody></table></div>`
    : `<div class="empty-preview">This sheet has headers but no data rows.</div>`;
  const completenessHtml = data.columns.map((column) => {
    const filledPercent = data.rowCount ? (column.filled / data.rowCount) * 100 : 0;
    return `<div class="chart-row">
      <span class="chart-label" title="${escapeHtml(column.name)}">${escapeHtml(column.name)}</span>
      <div class="chart-track" role="img" aria-label="${escapeHtml(column.name)}: ${numberFormat.format(filledPercent)} percent filled">
        <span class="chart-filled" style="width:${Math.min(filledPercent, 100)}%"></span>
      </div>
      <strong>${numberFormat.format(filledPercent)}%</strong>
    </div>`;
  }).join("");

  const numericColumns = data.columns.filter((column) => column.numeric);
  const maxAverage = Math.max(0, ...numericColumns.map((column) => Math.abs(column.numeric!.mean))) || 1;
  const numericHtml = numericColumns.length
    ? numericColumns.map((column) => {
        const average = column.numeric!.mean;
        const width = Math.abs(average) / maxAverage * 100;
        return `<div class="chart-row">
          <span class="chart-label" title="${escapeHtml(column.name)}">${escapeHtml(column.name)}</span>
          <div class="chart-track" role="img" aria-label="${escapeHtml(column.name)} average ${numberFormat.format(average)}">
            <span class="chart-filled numeric-bar${average < 0 ? " negative" : ""}" style="width:${width}%"></span>
          </div>
          <strong>${numberFormat.format(average)}</strong>
        </div>`;
      }).join("")
    : `<p class="chart-empty">No numeric columns were detected.</p>`;
  const categoryColumns = data.columns.filter((column) => column.topValues?.length);
  const categoryHtml = categoryColumns.length
    ? categoryColumns.map((column) => {
        const values = column.topValues ?? [];
        const maxCount = Math.max(1, ...values.map((item) => item.count));
        return `<article class="category-chart">
          <h3 title="${escapeHtml(column.name)}">${escapeHtml(column.name)}</h3>
          ${values.map((item) => `<div class="category-row">
            <span title="${escapeHtml(item.value)}">${escapeHtml(item.value)}</span>
            <div class="chart-track"><span class="chart-filled" style="width:${item.count / maxCount * 100}%"></span></div>
            <strong>${numberFormat.format(item.count)}</strong>
          </div>`).join("")}
        </article>`;
      }).join("")
    : `<p class="chart-empty">No categorical columns were detected.</p>`;
  const domain = data.domainAnalytics;
  const province = filters.province ?? "";
  const municipality = filters.municipality ?? "";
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
    farmerAgeSum: 0,
    farmerAgeCount: 0,
    duplicateRsbsaNumbers: 0,
    extraDuplicateRows: 0,
    monthlyTrend: {},
  };
  const domainSummary = domain?.summaries[JSON.stringify(locationPath)]
    ?? domain?.summaries["[]"]
    ?? defaultDomainSummary;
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
        age: "age",
        dateCreated: "date_created",
        province: "province",
        municipality: "municipality",
        barangay: "barangay",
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
  const trendEntries = Object.entries(domainSummary.monthlyTrend).sort(([a], [b]) => a.localeCompare(b)).slice(-12);
  const maxTrendCount = Math.max(1, ...trendEntries.map(([, count]) => count));
  const trendHtml = trendEntries.length
    ? trendEntries.map(([month, count]) => `<div class="trend-column" title="${escapeHtml(month)}: ${numberFormat.format(count)} records">
        <strong>${numberFormat.format(count)}</strong><span class="trend-bar" style="height:${Math.max(4, count / maxTrendCount * 110)}px"></span><small>${escapeHtml(month)}</small>
      </div>`).join("")
    : `<p class="chart-empty">No valid date_created values were detected.</p>`;
  const averageFarmerAge = domainSummary.farmerAgeCount
    ? numberFormat.format(domainSummary.farmerAgeSum / domainSummary.farmerAgeCount)
    : "—";

  target.innerHTML = `
    <div class="bi-report-layout">
      <nav class="bi-report-nav" aria-label="Report sections">
        <span class="bi-nav-heading">REPORT</span>
        <a href="#report-overview">Overview</a>
        <a href="#report-filters">Location filters</a>
        <a href="#report-visuals">Visuals</a>
        <a href="#report-fields">Field details</a>
        <a href="#report-preview">Data preview</a>
      </nav>
      <div class="bi-report-canvas">
        <div id="report-overview" class="bi-report-heading">
          <div><span class="eyebrow">SHEET INSIGHT · ANALYTICS</span><h2>${escapeHtml(data.fileName)}</h2><p class="muted">Worksheet: ${escapeHtml(data.sheetName)} · ${isPublic ? "Public read-only view" : "Shared report"}</p></div>
          ${canUpload ? '<button id="new-file" class="button secondary" type="button">Analyze another file</button>' : ""}
        </div>
        <div class="stat-grid bi-kpis">
          <article class="stat-card"><span>Data rows</span><strong>${numberFormat.format(data.rowCount)}</strong><small>excluding header</small></article>
          <article class="stat-card"><span>Columns</span><strong>${numberFormat.format(data.columns.length)}</strong><small>fields detected</small></article>
          <article class="stat-card"><span>Missing cells</span><strong>${numberFormat.format(data.columns.reduce((sum, column) => sum + column.missing, 0))}</strong><small>across all columns</small></article>
          <article class="stat-card"><span>Numeric fields</span><strong>${numberFormat.format(numericColumns.length)}</strong><small>with summary statistics</small></article>
        </div>
        <section id="report-filters" class="bi-section filter-section">
          <div class="bi-card-heading"><span>INTERACTIVE FILTERS</span><h3>Location</h3></div>
          <div class="filter-grid">
            <label>Province<select id="province-filter"${domain?.columns.province ? "" : " disabled"}>${makeOptions(domain?.locations.map((item) => item.province) ?? [], province, "provinces")}</select></label>
            <label>Municipality<select id="municipality-filter"${province && domain?.columns.municipality ? "" : " disabled"}>${makeOptions(municipalityOptions.map((item) => item.municipality), municipality, "municipalities")}</select></label>
            <label>Barangay<select id="barangay-filter"${municipality && domain?.columns.barangay ? "" : " disabled"}>${makeOptions(barangayOptions, barangay, "barangays")}</select></label>
            <button id="clear-filters" class="button secondary" type="button"${province || municipality || barangay ? "" : " disabled"}>Clear filters</button>
          </div>
          <p class="filter-note">Selections update farmer, fisherfolk, farmworker, age, duplicate RSBSA, and monthly trend statistics.</p>
          ${domainNotice}
          <div class="detected-fields">${detectedColumns}</div>
        </section>
        <div class="stat-grid domain-kpis">
          <article class="stat-card"><span>Farmers · Yes</span><strong>${numberFormat.format(domainSummary.farmersYes)}</strong><small>records declaring Yes</small></article>
          <article class="stat-card"><span>Fisherfolk · Yes</span><strong>${numberFormat.format(domainSummary.fisherfolkYes)}</strong><small>records declaring Yes</small></article>
          <article class="stat-card"><span>Farmworkers · Yes</span><strong>${numberFormat.format(domainSummary.farmworkersYes)}</strong><small>records declaring Yes</small></article>
          <article class="stat-card"><span>Average farmer age</span><strong>${averageFarmerAge}</strong><small>among farmers declaring Yes</small></article>
          <article class="stat-card"><span>Repeated RSBSA numbers</span><strong>${numberFormat.format(domainSummary.duplicateRsbsaNumbers)}</strong><small>unique numbers appearing more than once</small></article>
          <article class="stat-card"><span>Extra duplicate rows</span><strong>${numberFormat.format(domainSummary.extraDuplicateRows)}</strong><small>occurrences beyond the first</small></article>
        </div>
        <div id="report-visuals" class="bi-chart-grid">
          <section class="bi-chart-card"><div class="bi-card-heading"><span>DATA QUALITY</span><h3>Completeness by column</h3></div><div class="completeness-chart">${completenessHtml || '<p class="chart-empty">No columns to chart.</p>'}</div></section>
          <section class="bi-chart-card"><div class="bi-card-heading"><span>NUMERIC ANALYSIS</span><h3>Average by field</h3></div><div class="completeness-chart">${numericHtml}</div></section>
          <section class="bi-chart-card bi-category-card"><div class="bi-card-heading"><span>CATEGORY DISTRIBUTION</span><h3>Most common values</h3></div><div class="category-chart-grid">${categoryHtml}</div></section>
          <section class="bi-chart-card bi-category-card"><div class="bi-card-heading"><span>REGISTRATION TREND</span><h3>Records by month created</h3></div><div class="trend-chart">${trendHtml}</div></section>
        </div>
        <section id="report-fields" class="bi-section"><div class="bi-card-heading"><span>PROFILE</span><h3>Column details</h3></div><div class="column-grid">${columnsHtml}</div></section>
        <section id="report-preview" class="bi-section"><div class="bi-card-heading"><span>DATA</span><h3>First ${numberFormat.format(data.preview.length)} rows</h3></div>${previewHtml}<p class="preview-note">${isPublic ? "This public link exposes only the displayed preview, not the original workbook." : "Only the first eight rows are included in this report."}</p></section>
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
  target.querySelector<HTMLSelectElement>("#province-filter")?.addEventListener("change", (event) => {
    renderResults(data, canUpload, target, isPublic, { province: (event.target as HTMLSelectElement).value }, false);
  });
  target.querySelector<HTMLSelectElement>("#municipality-filter")?.addEventListener("change", (event) => {
    renderResults(data, canUpload, target, isPublic, {
      province,
      municipality: (event.target as HTMLSelectElement).value,
    }, false);
  });
  target.querySelector<HTMLSelectElement>("#barangay-filter")?.addEventListener("change", (event) => {
    renderResults(data, canUpload, target, isPublic, {
      province,
      municipality,
      barangay: (event.target as HTMLSelectElement).value,
    }, false);
  });
  target.querySelector<HTMLButtonElement>("#clear-filters")?.addEventListener("click", () => {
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
    renderResults(body as Analysis, true);
    await loadShareLink();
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
