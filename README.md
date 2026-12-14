# Sheet Insight

A private spreadsheet profiler built with TypeScript and Node.js. Upload a CSV, XLSX, or XLS worksheet to see a data preview, inferred column types, missing and unique values, numeric summaries, and common text values.

Uploads are kept in memory for analysis and are not written to disk. The first worksheet in an Excel workbook is analyzed by default. Uploads are limited to 20 MB and worksheets to 100,000 data rows.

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

`POST /api/analyze` accepts a multipart form field named `file`. It returns JSON containing the worksheet name, row count, column insights, and an eight-row preview. Supported extensions are `.csv`, `.xlsx`, and `.xls`.
