import express from "express";
import multer from "multer";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { analyzeWorkbook } from "./analyzer.js";

const app = express();
const port = Number(process.env.PORT ?? 3000);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024, files: 1 },
});
const publicDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public");
const allowedExtensions = new Set([".csv", ".xlsx", ".xls"]);

app.use(express.static(publicDirectory));

app.post("/api/analyze", (request, response) => {
  upload.single("file")(request, response, (uploadError?: unknown) => {
    if (uploadError) {
      const message = uploadError instanceof multer.MulterError && uploadError.code === "LIMIT_FILE_SIZE"
        ? "File is too large. The maximum upload size is 20 MB."
        : uploadError instanceof Error
          ? uploadError.message
          : "The file could not be uploaded.";
      response.status(400).json({ error: message });
      return;
    }

    const file = request.file;
    if (!file) {
      response.status(400).json({ error: "Choose an Excel or CSV file to analyze." });
      return;
    }
    if (!allowedExtensions.has(path.extname(file.originalname).toLowerCase())) {
      response.status(415).json({ error: "Unsupported file type. Upload a .csv, .xlsx, or .xls file." });
      return;
    }

    try {
      const sheet = typeof request.query.sheet === "string" ? request.query.sheet : undefined;
      response.json(analyzeWorkbook(file.buffer, file.originalname, sheet));
    } catch (error) {
      response.status(400).json({
        error: error instanceof Error ? error.message : "The file could not be analyzed.",
      });
    }
  });
});

app.listen(port, () => {
  console.log(`Sheet Insight is running at http://localhost:${port}`);
});
