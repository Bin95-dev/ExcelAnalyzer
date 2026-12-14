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

interface Analysis {
  fileName: string;
  sheetName: string;
  rowCount: number;
  columns: ColumnAnalysis[];
  preview: Array<Record<string, string | number | boolean | null>>;
}

const form = document.querySelector<HTMLFormElement>("#upload-form")!;
const fileInput = document.querySelector<HTMLInputElement>("#file-input")!;
const dropZone = document.querySelector<HTMLElement>("#drop-zone")!;
const fileNameLabel = document.querySelector<HTMLElement>("#file-name")!;
const submitButton = document.querySelector<HTMLButtonElement>("#analyze-button")!;
const statusMessage = document.querySelector<HTMLElement>("#status-message")!;
const results = document.querySelector<HTMLElement>("#results")!;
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

function renderResults(data: Analysis): void {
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

  results.innerHTML = `
    <div class="result-title"><div><span class="eyebrow">YOUR REPORT</span><h2>${escapeHtml(data.fileName)}</h2><p class="muted">Worksheet: ${escapeHtml(data.sheetName)}</p></div><button id="new-file" class="button secondary" type="button">Analyze another file</button></div>
    <div class="stat-grid">
      <article class="stat-card"><span>Data rows</span><strong>${numberFormat.format(data.rowCount)}</strong><small>excluding header</small></article>
      <article class="stat-card"><span>Columns</span><strong>${numberFormat.format(data.columns.length)}</strong><small>fields detected</small></article>
      <article class="stat-card"><span>Missing cells</span><strong>${numberFormat.format(data.columns.reduce((sum, column) => sum + column.missing, 0))}</strong><small>across all columns</small></article>
    </div>
    <section class="report-section"><div class="section-title"><div><span class="eyebrow">FIELD BREAKDOWN</span><h2>Column insights</h2></div></div><div class="column-grid">${columnsHtml}</div></section>
    <section class="report-section"><div class="section-title"><div><span class="eyebrow">FIRST ${numberFormat.format(data.preview.length)} ROWS</span><h2>Data preview</h2></div></div>${previewHtml}</section>`;
  results.classList.remove("hidden");
  document.querySelector<HTMLButtonElement>("#new-file")?.addEventListener("click", () => {
    form.reset();
    fileNameLabel.textContent = "Choose a file or drag it here";
    results.classList.add("hidden");
    statusMessage.textContent = "";
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
  results.scrollIntoView({ behavior: "smooth", block: "start" });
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
    renderResults(body as Analysis);
  } catch (error) {
    statusMessage.textContent = error instanceof Error ? error.message : "Something went wrong while analyzing this file.";
    statusMessage.className = "status error";
  } finally {
    submitButton.disabled = false;
    submitButton.innerHTML = "Analyze file <span aria-hidden=\"true\">→</span>";
  }
});
