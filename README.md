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

Administrators can create an unlisted public share link from **User management → Share report**. Select which columns may appear in the eight-row public preview; selections take effect when the link is created or regenerated. No columns are selected by default, so an empty selection exposes no worksheet data. Public links cannot access the original workbook or upload data. Regenerating or revoking the link invalidates previous links. Share settings are stored in `data/public-share.json`.
Public links expose only the explicitly selected preview columns and their first eight rows. They do not include chart data, aggregate statistics, worksheet/column metadata beyond the selected fields, or the original file name. Links are unlisted bearer links; anyone who has the link can view its selected preview, so share them carefully.

The report also counts farmer, fisherfolk, and farmworker rows whose value is `Yes` (trimmed and case-insensitive), calculates average age for farmers declaring `Yes`, counts distinct `RSBSA_NO` values as registrations, shows a year-filterable monthly trend for records created from `date_created` (including zero-count months), counts records by `cropname`, groups crop names into Rice, Corn, High Value Crops, Livestock, and Poultry using name keywords (unmatched crop names are grouped as High Value Crops), counts records by agency, and sums `crop_area` hectares by crop. Province, municipality, and barangay filters cascade and update these statistics and charts, as well as row and missing-cell counts. Active location selections are shown as chips; KPI descriptions clarify whether values represent rows or distinct identifiers. The column-details profile and completeness chart are not shown. Column matching ignores case, spaces, and punctuation and supports headers such as `rsbsa_no`, `farmer_address_prv`, `farmer_address_mun`, and `farmer_address_bgy`; detected headers are shown in the report. Re-upload a spreadsheet to refresh a saved report with location-filtered column statistics.

DOB detection recognizes `birthday` as a date-of-birth header; re-upload an existing analysis to recalculate its age summaries.

Gender demographics include bar and pie charts based on unique `RSBSA_NO` registrations, plus age brackets (Under 18, 18–29, 30–44, 45–59, and 60+) calculated from valid birth dates. The average-age KPI also uses unique registrations.

The **Count by crop name** and **Total area by crop** charts paginate eight crop names at a time; the agency chart also paginates eight agencies at a time. All three respond to the active location filters.

Signed-in reports include a consolidated farmer list with one row per distinct `RSBSA_NO`, all declared crops joined into one field, and search, sex/crop filters, location filters, and CSV export. Its summary reports unique registrations, registrations with valid birth dates, average age based on one valid DOB per unique RSBSA number, and source rows with a declared crop. Invalid or future birth dates are excluded from the age statistics. The original crop-level rows and charts are unchanged. Public links do not expose the consolidated farmer list or aggregate dashboard.

Login attempts are limited to 10 per client IP in a 15-minute window; successful logins do not count toward the limit. Password resets and role changes invalidate existing sessions for that account.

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
