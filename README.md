# Sheet Insight

A private spreadsheet profiler built with TypeScript and Node.js. Upload a CSV, XLSX, or XLS worksheet to see a data preview, inferred column types, missing and unique values, numeric summaries, and common text values.

Uploaded files are kept in memory and are not written to disk. The first worksheet in an Excel workbook is analyzed by default. The latest analysis report is saved as `data/latest-analysis.json` so signed-in users can view its charts, analytics, and eight-row preview. There is no application file-size or worksheet-row limit.

## Authentication

The dashboard requires sign-in. On first startup, an initial `admin` account is created:

- Set `ADMIN_USERNAME` and `ADMIN_PASSWORD` before first startup to choose the initial credentials.
- If `ADMIN_PASSWORD` is not set, a generated password is printed once in the server console.
- Set `SESSION_SECRET` to keep session cookies stable across restarts.
- Optionally set `DATA_DIRECTORY` to change where account and shared-report JSON files are stored.
- Account creation is admin-only. To reset a lost admin password without deleting accounts or reports, stop the server and run `npm run reset:admin-password`. The generated password is printed once in the terminal.

Administrators can upload and analyze spreadsheets, create users, change roles, reset passwords only through account updates, and delete users. Standard users can sign in and view the latest shared dashboard report, chart, and data preview, but cannot upload files or access user management. Accounts are stored with salted password hashes in `data/users.json`; the shared analysis is stored in `data/latest-analysis.json`.

Administrators can create an unlisted public share link from **User management → Share report**. Select which columns may appear in the eight-row public preview; selections take effect when the link is created or regenerated. No columns are selected by default, so an empty selection shares charts and aggregates without row data. Public links cannot access the original workbook or upload data. Regenerating or revoking the link invalidates previous links. Share settings are stored in `data/public-share.json`.

The report also counts farmer, fisherfolk, and farmworker rows whose value is `Yes` (trimmed and case-insensitive), calculates average age for farmers declaring `Yes`, counts repeated RSBSA numbers and extra duplicate rows, charts records created per month from `date_created`, counts records by `cropname`, and sums `crop_area` hectares by crop. Province, municipality, and barangay filters cascade and update these statistics and charts, as well as row and missing-cell counts and numeric averages. Active location selections are shown as chips; KPI descriptions clarify whether values represent rows or distinct identifiers. The column-details profile and completeness chart are not shown. Column matching ignores case, spaces, and punctuation and supports headers such as `rsbsa_no`, `farmer_address_prv`, `farmer_address_mun`, and `farmer_address_bgy`; detected headers are shown in the report. Re-upload a spreadsheet to refresh a saved report with location-filtered column statistics. Public links include these aggregates and geographic filter values, but do not expose the full list of RSBSA numbers.

## Requirements

- Node.js 22.18 or newer
- npm

## Run locally

```sh
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). For a production build, run `npm run build` and then `npm start`.

## Analysis API

`POST /api/analyze` accepts a multipart form field named `file` and is administrator-only. It returns JSON containing the worksheet name, row count, column insights, and an eight-row preview. `GET /api/report` returns the latest shared analysis to any signed-in user. Supported extensions are `.csv`, `.xlsx`, and `.xls`.

`POST /api/share` and `DELETE /api/share` manage the unlisted public link and are administrator-only. `POST /api/share` accepts `{"previewColumns":["field_name"]}`; an empty list shares no row-preview fields. Public report pages are served at `/share/{token}`.
