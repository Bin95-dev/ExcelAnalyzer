import express from "express";
import multer from "multer";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import crypto from "node:crypto";
import session from "express-session";
import cookieParser from "cookie-parser";
import { rateLimit } from "express-rate-limit";
import { analyzeWorkbook, type Analysis } from "./analyzer.js";

declare module "express-session" {
  interface SessionData {
    userId?: string;
    userVersion?: number;
  }
}

type UserRole = "admin" | "user";

interface StoredUser {
  id: string;
  username: string;
  passwordHash: string;
  role: UserRole;
  createdAt: string;
  sessionVersion?: number;
}

interface StoredPublicShare {
  token?: string;
  previewColumns?: string[];
}

const app = express();
const port = Number(process.env.PORT ?? 3000);
const projectDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const usersDirectory = path.resolve(process.env.DATA_DIRECTORY ?? path.join(projectDirectory, "data"));
const usersFile = path.join(usersDirectory, "users.json");
const latestAnalysisFile = path.join(usersDirectory, "latest-analysis.json");
const publicShareFile = path.join(usersDirectory, "public-share.json");
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { files: 1 },
});
const loginRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  handler: (_request, response) => {
    response.status(429).json({ error: "Too many login attempts. Please try again later." });
  },
});
const publicDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public");
const allowedExtensions = new Set([".csv", ".xlsx", ".xls"]);

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, encoded: string): boolean {
  const [salt, expected] = encoded.split(":");
  if (!salt || !expected) return false;
  const actual = crypto.scryptSync(password, salt, 64);
  const expectedBuffer = Buffer.from(expected, "hex");
  return actual.length === expectedBuffer.length && crypto.timingSafeEqual(actual, expectedBuffer);
}

function loadUsers(): StoredUser[] {
  fs.mkdirSync(usersDirectory, { recursive: true });
  if (!fs.existsSync(usersFile)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(usersFile, "utf8")) as StoredUser[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    throw new Error("The user data file could not be read.");
  }
}

let users = loadUsers();
let latestAnalysis: Analysis | null = fs.existsSync(latestAnalysisFile)
  ? JSON.parse(fs.readFileSync(latestAnalysisFile, "utf8")) as Analysis
  : null;
const storedPublicShare: StoredPublicShare | null = fs.existsSync(publicShareFile)
  ? JSON.parse(fs.readFileSync(publicShareFile, "utf8")) as StoredPublicShare
  : null;
let publicShareToken: string | null = storedPublicShare?.token ?? null;
let publicPreviewColumns = Array.isArray(storedPublicShare?.previewColumns)
  ? storedPublicShare.previewColumns.filter((column): column is string => typeof column === "string")
  : [];

if (users.length === 0) {
  const username = process.env.ADMIN_USERNAME?.trim() || "admin";
  const generatedPassword = crypto.randomBytes(12).toString("base64url");
  const password = process.env.ADMIN_PASSWORD || generatedPassword;
  users = [{
    id: crypto.randomUUID(),
    username,
    passwordHash: hashPassword(password),
    role: "admin",
    createdAt: new Date().toISOString(),
    sessionVersion: 0,
  }];
  fs.writeFileSync(usersFile, JSON.stringify(users, null, 2));
  if (!process.env.ADMIN_PASSWORD) {
    console.log(`Initial admin account: ${username}`);
    console.log(`Initial admin password: ${password}`);
  }
}

function saveUsers(): void {
  fs.writeFileSync(usersFile, JSON.stringify(users, null, 2));
}

function savePublicShare(): void {
  fs.writeFileSync(publicShareFile, JSON.stringify({
    token: publicShareToken,
    previewColumns: publicPreviewColumns,
  }), { mode: 0o600 });
}

function publicUser(user: StoredUser) {
  return { id: user.id, username: user.username, role: user.role, createdAt: user.createdAt };
}

function findSessionUser(request: express.Request): StoredUser | undefined {
  const user = users.find((candidate) => candidate.id === request.session.userId);
  return user && (request.session.userVersion ?? 0) === (user.sessionVersion ?? 0)
    ? user
    : undefined;
}

function requireAuth(request: express.Request, response: express.Response, next: express.NextFunction): void {
  if (!findSessionUser(request)) {
    response.status(401).json({ error: "Please log in." });
    return;
  }
  next();
}

function requireAdmin(request: express.Request, response: express.Response, next: express.NextFunction): void {
  const user = findSessionUser(request);
  if (!user) {
    response.status(401).json({ error: "Please log in." });
    return;
  }
  if (user.role !== "admin") {
    response.status(403).json({ error: "Administrator access is required." });
    return;
  }
  next();
}

app.use(express.json());
app.use(cookieParser());
app.use(session({
  name: "sheetinsight.sid",
  secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex"),
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 8 * 60 * 60 * 1000,
  },
}));
app.use(express.static(publicDirectory));

app.get("/share/:token", (_request, response) => {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("X-Robots-Tag", "noindex, nofollow");
  response.sendFile(path.join(publicDirectory, "index.html"));
});

app.get("/api/session", (request, response) => {
  const user = findSessionUser(request);
  response.json({ user: user ? publicUser(user) : null });
});

app.get("/api/report", requireAuth, (_request, response) => {
  response.json({ analysis: latestAnalysis });
});

app.get("/api/share", requireAdmin, (_request, response) => {
  const availableColumns = new Set(latestAnalysis?.columns.map((column) => column.name) ?? []);
  response.json({
    reportAvailable: latestAnalysis !== null,
    url: publicShareToken ? `/share/${publicShareToken}` : null,
    columns: [...availableColumns],
    previewColumns: publicPreviewColumns.filter((column) => availableColumns.has(column)),
  });
});

app.post("/api/share", requireAdmin, (request, response) => {
  if (!latestAnalysis) {
    response.status(409).json({ error: "Upload a spreadsheet before creating a public link." });
    return;
  }
  const requestedColumns: unknown = request.body?.previewColumns ?? [];
  if (!Array.isArray(requestedColumns) || !requestedColumns.every((column) => typeof column === "string")) {
    response.status(400).json({ error: "Choose valid columns for the public preview." });
    return;
  }
  const selectedColumns = [...new Set(requestedColumns.filter((column): column is string => typeof column === "string"))];
  const availableColumns = new Set(latestAnalysis.columns.map((column) => column.name));
  if (selectedColumns.some((column) => !availableColumns.has(column))) {
    response.status(400).json({ error: "A selected preview column is not in the current report." });
    return;
  }
  publicShareToken = crypto.randomBytes(32).toString("base64url");
  publicPreviewColumns = selectedColumns;
  savePublicShare();
  response.status(201).json({ url: `/share/${publicShareToken}` });
});

app.delete("/api/share", requireAdmin, (_request, response) => {
  if (fs.existsSync(publicShareFile)) fs.unlinkSync(publicShareFile);
  publicShareToken = null;
  publicPreviewColumns = [];
  response.json({ success: true });
});

app.get("/api/public/report/:token", (request, response) => {
  const providedToken = request.params.token;
  const validToken = publicShareToken
    && providedToken.length === publicShareToken.length
    && crypto.timingSafeEqual(Buffer.from(providedToken), Buffer.from(publicShareToken));
  if (!validToken || !latestAnalysis) {
    response.status(404).json({ error: "This public report is unavailable." });
    return;
  }
  response.setHeader("Cache-Control", "no-store");
  const availableColumns = new Set(latestAnalysis.columns.map((column) => column.name));
  const previewColumns = publicPreviewColumns.filter((column) => availableColumns.has(column));
  response.json({
    analysis: {
      fileName: "Shared report",
      sheetName: "Shared data",
      columns: latestAnalysis.columns
        .filter((column) => previewColumns.includes(column.name))
        .map(({ name }) => ({ name })),
      preview: previewColumns.length
        ? latestAnalysis.preview.map((row) =>
            Object.fromEntries(previewColumns.map((column) => [column, row[column] ?? null])),
          )
        : [],
      publicPreviewColumns: previewColumns,
    },
  });
});

app.post("/api/login", loginRateLimit, (request, response) => {
  const username = typeof request.body?.username === "string" ? request.body.username.trim() : "";
  const password = typeof request.body?.password === "string" ? request.body.password : "";
  const user = users.find((candidate) => candidate.username.toLowerCase() === username.toLowerCase());
  if (!user || !verifyPassword(password, user.passwordHash)) {
    response.status(401).json({ error: "Invalid username or password." });
    return;
  }
  request.session.regenerate((error) => {
    if (error) {
      response.status(500).json({ error: "The session could not be created." });
      return;
    }
    request.session.userId = user.id;
    request.session.userVersion = user.sessionVersion ?? 0;
    response.json({ user: publicUser(user) });
  });
});

app.post("/api/logout", requireAuth, (request, response) => {
  request.session.destroy((error) => {
    if (error) {
      response.status(500).json({ error: "The session could not be ended." });
      return;
    }
    response.clearCookie("sheetinsight.sid");
    response.json({ success: true });
  });
});

app.get("/api/users", requireAdmin, (_request, response) => {
  response.json(users.map(publicUser));
});

app.post("/api/users", requireAdmin, (request, response) => {
  const username = typeof request.body?.username === "string" ? request.body.username.trim() : "";
  const password = typeof request.body?.password === "string" ? request.body.password : "";
  const role: UserRole = request.body?.role === "admin" ? "admin" : "user";
  if (username.length < 2 || username.length > 50) {
    response.status(400).json({ error: "Username must be 2 to 50 characters." });
    return;
  }
  if (password.length < 8) {
    response.status(400).json({ error: "Password must be at least 8 characters." });
    return;
  }
  if (users.some((user) => user.username.toLowerCase() === username.toLowerCase())) {
    response.status(409).json({ error: "That username is already in use." });
    return;
  }
  const user: StoredUser = {
    id: crypto.randomUUID(),
    username,
    passwordHash: hashPassword(password),
    role,
    createdAt: new Date().toISOString(),
    sessionVersion: 0,
  };
  users.push(user);
  saveUsers();
  response.status(201).json(publicUser(user));
});

app.patch("/api/users/:id", requireAdmin, (request, response) => {
  const user = users.find((candidate) => candidate.id === request.params.id);
  if (!user) {
    response.status(404).json({ error: "User not found." });
    return;
  }

  if (typeof request.body?.username === "string") {
    const username = request.body.username.trim();
    if (username.length < 2 || username.length > 50) {
      response.status(400).json({ error: "Username must be 2 to 50 characters." });
      return;
    }
    if (users.some((candidate) => candidate.id !== user.id && candidate.username.toLowerCase() === username.toLowerCase())) {
      response.status(409).json({ error: "That username is already in use." });
      return;
    }
    user.username = username;
  }
  let invalidateSessions = false;
  if ((request.body?.role === "admin" || request.body?.role === "user") && request.body.role !== user.role) {
    if (request.body.role === "user" && user.role === "admin"
      && users.filter((candidate) => candidate.role === "admin").length === 1) {
      response.status(400).json({ error: "At least one administrator is required." });
      return;
    }
    user.role = request.body.role;
    invalidateSessions = true;
  }
  if (typeof request.body?.password === "string" && request.body.password.length > 0) {
    if (request.body.password.length < 8) {
      response.status(400).json({ error: "Password must be at least 8 characters." });
      return;
    }
    user.passwordHash = hashPassword(request.body.password);
    invalidateSessions = true;
  }
  if (invalidateSessions) user.sessionVersion = (user.sessionVersion ?? 0) + 1;
  saveUsers();
  response.json(publicUser(user));
});

app.delete("/api/users/:id", requireAdmin, (request, response) => {
  const user = users.find((candidate) => candidate.id === request.params.id);
  if (!user) {
    response.status(404).json({ error: "User not found." });
    return;
  }
  if (user.id === request.session.userId) {
    response.status(400).json({ error: "You cannot delete your own account." });
    return;
  }
  if (user.role === "admin" && users.filter((candidate) => candidate.role === "admin").length === 1) {
    response.status(400).json({ error: "At least one administrator is required." });
    return;
  }
  users = users.filter((candidate) => candidate.id !== user.id);
  saveUsers();
  response.json({ success: true });
});

app.post("/api/analyze", requireAdmin, (request, response) => {
  upload.single("file")(request, response, (uploadError?: unknown) => {
    if (uploadError) {
      const message = uploadError instanceof Error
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
      const analysis = analyzeWorkbook(file.buffer, file.originalname, sheet);
      fs.writeFileSync(latestAnalysisFile, JSON.stringify(analysis));
      latestAnalysis = analysis;
      response.json(analysis);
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
