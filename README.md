# Sheet Insight

A private spreadsheet profiler built with TypeScript and Node.js. Upload a CSV, XLSX, or XLS worksheet to see a data preview, inferred column types, missing and unique values, numeric summaries, and common text values.

Uploaded files are processed in memory and are not kept as source files. The first worksheet in an Excel workbook is analyzed by default. The latest analysis, users, shared-report settings, audit events, and login sessions are stored in MySQL. The analysis is currently stored as one JSON document; registrations are not yet normalized for database-side pagination, so this migration alone does not establish a safe capacity for thousands of concurrent users. There is no application file-size or worksheet-row limit.

## Authentication

The dashboard requires sign-in. On first startup, an initial `admin` account is created:

- Set `ADMIN_USERNAME` and `ADMIN_PASSWORD` before first startup to choose the initial credentials.
- If `ADMIN_PASSWORD` is not set, a generated password is printed once in the server console.
- Set `DATABASE_URL` to the managed MySQL connection string. Use the provider's TLS requirements; production connections validate certificates by default. Set `MYSQL_SSL_CA` to a trusted CA file when the provider requires a custom CA, or set `MYSQL_SSL=true` to require TLS.
- Set a stable, high-entropy `SESSION_SECRET`; it is required in production. Set `DB_POOL_SIZE` to an integer from 1 to 100 if the default connection pool size of 10 needs adjustment.
- If TLS terminates at a reverse proxy, set `TRUST_PROXY` to the exact trusted proxy-hop count or trusted proxy IP/subnet list required by your deployment. Leave it unset when the Node process directly receives HTTPS traffic.
- Set `ADMIN_USERNAME` and `ADMIN_PASSWORD` before first startup when creating a fresh database. If the password is omitted, the generated initial password is printed once in the server console.
- Optionally set `DATA_DIRECTORY` to the directory containing legacy JSON data for the one-time import.
- User creation and management follow the Regional → Provincial → Municipal hierarchy. To reset a Regional administrator password without deleting accounts or reports, run `npm run reset:admin-password [username]`; the generated password is printed once in the terminal. The command now connects to MySQL and invalidates that account's existing sessions.

The app has three access levels: **Regional**, **Provincial**, and **Municipal**. The first admin account is a Regional user for BARMM. Regional users can upload reports and manage lower-level users; Provincial users are limited to their assigned province and can manage Municipal users there; Municipal users are limited to their assigned municipality and can manage Municipal accounts in that municipality. All authenticated reports, including farmer records, previews, charts, and exports, are filtered on the server to the user's jurisdiction. Uploads are assumed to contain BARMM data; province, municipality, and barangay options come from the latest analyzed workbook. Farmer registrations are consolidated separately within each province or municipality so a repeated RSBSA number cannot join crops or personal details across jurisdictions. Older saved analyses do not have these scoped lists; a Regional user must re-upload the workbook before localized users can view or export farmer registrations.

User accounts and salted password hashes are stored in MySQL. Full names, access level, account status, and geographic assignment are persisted there. Existing admin accounts are migrated to active Regional BARMM accounts. Existing standard-user accounts are retained but made inactive until a Regional user assigns their level and location. Provincial and Municipal users cannot upload global reports or create users at a higher access level.

Regional administrators can review the latest 5,000 audit events in the **Audit logs** panel. It records report views, searches and filters, registration-list pagination, CSV exports, registration-table and public-link copies, successful sign-ins/logouts, user creation/updates/deletions, report uploads, and public-share creation/revocation. Registration CSV export details include the export filename and number of registrations. Search terms, copied contents, passwords, worksheet contents, and IP addresses are not recorded. Logs support search, 25/50/100-row pagination with first/previous/next/last controls, and CSV export of all matching retained events. Audit events are persisted in MySQL. The logs API also requires Regional access; hiding the panel in the interface is not the access-control mechanism.

Regional users can create an unlisted public share link from **User management → Share report**. Select which columns may appear in the eight-row public preview; selections take effect when the link is created or regenerated. No columns are selected by default, so an empty selection exposes no worksheet data. Public links cannot access the original workbook or upload data. Regenerating or revoking the link invalidates previous links. Share settings are stored in MySQL.
Public links expose only the explicitly selected preview columns and their first eight rows. They do not include chart data, aggregate statistics, worksheet/column metadata beyond the selected fields, or the original file name. Links are unlisted bearer links; anyone who has the link can view its selected preview, so share them carefully.

The report also counts farmer, fisherfolk, and farmworker rows whose value is `Yes` (trimmed and case-insensitive), calculates average age for farmers declaring `Yes`, counts distinct `RSBSA_NO` values as registrations, shows a year-filterable monthly trend for records created from `date_created` (including zero-count months), counts records by `cropname`, groups crop names into Rice, Corn, High Value Crops, Livestock, and Poultry using name keywords (unmatched crop names are grouped as High Value Crops), counts records by agency, and sums `crop_area` hectares by crop. Province, municipality, and barangay filters cascade and update these statistics and charts, as well as row and missing-cell counts. Active location selections are shown as chips; KPI descriptions clarify whether values represent rows or distinct identifiers. The column-details profile and completeness chart are not shown. Column matching ignores case, spaces, and punctuation and supports headers such as `rsbsa_no`, `farmer_address_prv`, `farmer_address_mun`, and `farmer_address_bgy`; detected headers are shown in the report. Re-upload a spreadsheet to refresh a saved report with location-filtered column statistics.

DOB detection recognizes `birthday` as a date-of-birth header; re-upload an existing analysis to recalculate its age summaries.

Gender demographics include bar and pie charts based on unique `RSBSA_NO` registrations, plus age brackets (Under 18, 18–29, 30–44, 45–59, and 60+) calculated from valid birth dates. The average-age KPI also uses unique registrations.

The **Count by crop name** and **Total area by crop** charts paginate eight crop names at a time; the agency chart also paginates eight agencies at a time. All three respond to the active location filters.

Signed-in reports include a consolidated farmer list with one row per distinct `RSBSA_NO` within the user's authorized geography, all declared crops joined into one field, and search, sex/crop filters, location filters, and CSV export. Its summary reports unique registrations, registrations with valid birth dates, average age based on one valid DOB per unique RSBSA number, and source rows with a declared crop. Invalid or future birth dates are excluded from the age statistics. The original crop-level rows and charts are unchanged. User accounts can view and export their authorized report data; editing or deleting source workbook records is not currently supported. Public links do not expose the consolidated farmer list or aggregate dashboard.

Login attempts are limited to 10 per client IP in a 15-minute window; successful logins do not count toward the limit. Password resets and role changes invalidate existing sessions for that account.

For multiple application instances, sessions are stored in MySQL. Login and activity-event rate limits still use per-process memory and therefore are not shared across instances. Before exposing the service publicly, deploy it behind HTTPS, set `NODE_ENV=production`, `DATABASE_URL`, and a stable high-entropy `SESSION_SECRET`, and configure reverse-proxy trust only for known proxy hops. The application currently has no upload-size or worksheet-dimension limit, and the complete analysis is stored as a single JSON document; enforce resource limits and run representative load tests before using large workbooks or promising a concurrency target. Back up the MySQL database and retain the original JSON files after import. Do not treat unlisted public links as access control.

## MySQL setup and legacy data import

Use a managed MySQL 8.0+ database and create an application user limited to the application's database. Provide the connection details through your deployment's secret manager rather than committing them to the repository. Example environment variable names (use your provider's actual values):

```sh
DATABASE_URL='mysql://app-user:URL_ENCODED_PASSWORD@db-host:3306/sheet_insight'
SESSION_SECRET='a-stable-random-value-of-at-least-32-bytes'
MYSQL_SSL=true
DB_POOL_SIZE=10
# Optional: set only when TLS terminates at a trusted reverse proxy.
TRUST_PROXY=1
```

Replace `db-host`, the username, password, and database name with the actual values from your MySQL provider; `db-host` is only an example and will not resolve as written. For a local database, use `localhost`.

For non-production connections to `localhost` or a loopback IP, the app permits MySQL RSA public-key retrieval to support `caching_sha2_password` without requiring a local TLS certificate. This option is disabled in production; production MySQL connections require TLS.

Before the first startup, back up the existing `DATA_DIRECTORY` and database. Point `DATA_DIRECTORY` to the directory containing `users.json`, `latest-analysis.json`, `public-share.json`, and `audit-logs.json`, then start the application with `DATABASE_URL` configured. The first startup creates the MySQL tables and imports the JSON files in a transaction, preserving existing password hashes, account records, report contents, share configuration, and up to 5,000 audit events. The server checks that `max_allowed_packet` is large enough for the legacy analysis and reports the required size if it is not; large reports may need the MySQL server setting raised before import. Existing admin users become active Regional BARMM users; existing standard users remain inactive until assigned a level and location. The original JSON files are not deleted.

The import is marked complete in MySQL and will not run again. If MySQL already has users while JSON files remain and the import marker is unset, startup deliberately stops instead of overwriting either side; back up both stores and resolve the migration state before retrying. To roll back to the old application, stop writes first and restore the pre-migration application and matching JSON backup. MySQL changes made after import are not automatically copied back to JSON.

## Requirements

- Node.js 22.18 or newer
- npm

## Run locally

```sh
npm install
npm run dev
```

Configure `DATABASE_URL` and `SESSION_SECRET` before running the app; local development also requires a reachable MySQL database. Open [http://localhost:3000](http://localhost:3000). For a production build, run `npm run build` and then `npm start`.

## Analysis API

`POST /api/analyze` accepts a multipart form field named `file` and is Regional-only. `GET /api/report` returns the latest analysis filtered to the signed-in user's jurisdiction. Supported extensions are `.csv`, `.xlsx`, and `.xls`.

`GET /api/users/options` returns the caller's permitted user levels and location options. `GET`, `POST`, `PATCH`, and `DELETE /api/users` enforce the caller's jurisdiction on the server. `POST /api/share` and `DELETE /api/share` manage the unlisted public link and are Regional-only. `POST /api/share` accepts `{"previewColumns":["field_name"]}`; an empty list shares no row-preview fields. Public report pages are served at `/share/{token}`.
