import express from "express";
import multer from "multer";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";
import session from "express-session";
import cookieParser from "cookie-parser";
import { rateLimit } from "express-rate-limit";
import { analyzeWorkbook, type Analysis, type GeographicLocation } from "./analyzer.js";
import {
  closeDatabase,
  createUser,
  deleteUser,
  findUserById,
  findUserByUsername,
  getAuditLogs,
  getAuditLogsForExport,
  getLatestAnalysis,
  getPublicShare,
  initializeDatabase,
  listUsers,
  recordAuditLog as insertAuditLog,
  saveLatestAnalysis,
  savePublicShare,
  saveUser,
} from "./mysql-database.js";
import { MySQLSessionStore } from "./mysql-session-store.js";
import type { AuditLogEntry, StoredPublicShare, StoredUser, UserLevel } from "./models.js";

declare module "express-session" {
  interface SessionData {
    userId?: string;
    userVersion?: number;
  }
}

declare global {
  namespace Express {
    interface Request {
      authenticatedUser?: StoredUser;
    }
  }
}

// Load variables from the project's .env file (if present) before anything reads
// process.env. Variables already set in the shell take priority over the file.
const envFile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.env");
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const BARMM_REGION = "BARMM";

const app = express();
const port = Number(process.env.PORT ?? 3000);
const projectDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dataDirectory = path.resolve(process.env.DATA_DIRECTORY ?? path.join(projectDirectory, "data"));
const defaultAuditLogPageSize = 50;
const auditLogPageSizes = new Set([25, 50, 100]);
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
const userAuditEventRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 1000,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_request, response) => {
    response.status(429).json({ error: "Too many activity events. Please try again later." });
  },
});
const userAuditActions = new Set([
  "registration_exported",
  "registration_copied",
  "registration_search_used",
  "registration_filter_changed",
  "registration_page_changed",
  "location_filter_changed",
  "chart_page_changed",
  "trend_year_filter_changed",
  "public_link_copied",
]);
const publicDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public");
const allowedExtensions = new Set([".csv", ".xlsx", ".xls"]);
const sessionSecret = process.env.SESSION_SECRET;
if (process.env.NODE_ENV === "production"
  && (!sessionSecret || Buffer.byteLength(sessionSecret, "utf8") < 32)) {
  throw new Error("Set SESSION_SECRET to a stable, high-entropy value of at least 32 bytes in production.");
}
const databasePool = await initializeDatabase(dataDirectory);
const mysqlSessionStore = new MySQLSessionStore(databasePool);
const trustedProxy = process.env.TRUST_PROXY?.trim();
if (trustedProxy) {
  app.set(
    "trust proxy",
    /^\d+$/.test(trustedProxy)
      ? Number(trustedProxy)
      : trustedProxy.split(",").map((value) => value.trim()).filter(Boolean),
  );
}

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

function isDuplicateUsernameError(error: unknown): boolean {
  return typeof error === "object"
    && error !== null
    && "code" in error
    && error.code === "ER_DUP_ENTRY";
}

async function recordAuditLog(
  actor: StoredUser,
  action: string,
  target?: StoredUser,
  details = "",
): Promise<void> {
  const actorName = [actor.firstName, actor.middleName, actor.lastName].filter(Boolean).join(" ");
  const entry: AuditLogEntry = {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    actorName: actorName || actor.username,
    actorUsername: actor.username,
    actorLevel: actor.level ?? "unassigned",
    actorScope: actor.level === "regional"
      ? actor.region ?? ""
      : [actor.province, actor.municipality].filter(Boolean).join(" · "),
    action,
    targetUsername: target?.username ?? "",
    details: details.slice(0, 300),
  };
  await insertAuditLog(entry);
}

function auditCsvField(value: unknown): string {
  const text = String(value ?? "");
  const safeText = /^[\t\r ]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safeText.replace(/"/g, '""')}"`;
}

function hasJurisdiction(user: StoredUser): boolean {
  if (!user.level || user.region !== BARMM_REGION) return false;
  if (user.level === "regional") return true;
  if (!user.province) return false;
  if (user.level === "provincial") return true;
  return Boolean(user.municipality);
}

function publicUser(user: StoredUser) {
  return {
    id: user.id,
    username: user.username,
    firstName: user.firstName ?? "",
    middleName: user.middleName ?? "",
    lastName: user.lastName ?? "",
    level: user.level ?? null,
    region: user.region ?? "",
    province: user.province ?? "",
    municipality: user.municipality ?? "",
    barangay: user.level === "municipal" ? "All barangays" : "",
    status: user.isActive ? "active" : "inactive",
    createdAt: user.createdAt,
  };
}

function findSessionUser(request: express.Request): StoredUser | undefined {
  const user = request.authenticatedUser;
  return user && user.isActive === true && hasJurisdiction(user)
    && (request.session.userVersion ?? 0) === (user.sessionVersion ?? 0)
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

function requireRegional(request: express.Request, response: express.Response, next: express.NextFunction): void {
  const user = findSessionUser(request);
  if (!user) {
    response.status(401).json({ error: "Please log in." });
    return;
  }
  if (user.level !== "regional") {
    response.status(403).json({ error: "Regional access is required." });
    return;
  }
  next();
}

function requireUserManager(request: express.Request, response: express.Response, next: express.NextFunction): void {
  const user = findSessionUser(request);
  if (!user) {
    response.status(401).json({ error: "Please log in." });
    return;
  }
  if (!user.level) {
    response.status(403).json({ error: "A user level must be assigned before managing accounts." });
    return;
  }
  next();
}

type AsyncRoute = (request: express.Request, response: express.Response) => Promise<void>;

function asyncHandler(handler: AsyncRoute): express.RequestHandler {
  return (request, response, next) => {
    void handler(request, response).catch(next);
  };
}

function userLocations(analysis: Analysis | null): GeographicLocation[] {
  return analysis?.domainAnalytics?.locations ?? [];
}

function isWithinUserScope(actor: StoredUser, target: StoredUser): boolean {
  if (actor.level === "regional") {
    return target.region === BARMM_REGION
      || (target.isActive === false && !target.level);
  }
  if (actor.level === "provincial") {
    return target.region === actor.region && target.province === actor.province;
  }
  return actor.level === "municipal"
    && target.region === actor.region
    && target.province === actor.province
    && target.municipality === actor.municipality;
}

function levelRank(level: UserLevel): number {
  return level === "regional" ? 3 : level === "provincial" ? 2 : 1;
}

function canManageTarget(actor: StoredUser, target: StoredUser): boolean {
  if (actor.id === target.id || !isWithinUserScope(actor, target)) return false;
  if (!target.level) return actor.level === "regional" && target.isActive === false;
  if (!actor.level) return false;
  return levelRank(target.level) < levelRank(actor.level)
    || (actor.level === "municipal" && target.level === "municipal");
}

function creatableLevels(actor: StoredUser): UserLevel[] {
  if (actor.level === "regional") return ["provincial", "municipal"];
  if (actor.level === "provincial" || actor.level === "municipal") return ["municipal"];
  return [];
}

function scopedLocations(actor: StoredUser, locations: GeographicLocation[]): GeographicLocation[] {
  if (actor.level === "regional") return locations;
  return locations
    .filter((location) => location.province === actor.province)
    .map((location) => actor.level === "municipal"
      ? {
          ...location,
          municipalities: location.municipalities.filter(
            (municipality) => municipality.municipality === actor.municipality,
          ),
        }
      : location);
}

function validateAssignment(
  actor: StoredUser,
  level: UserLevel,
  region: unknown,
  province: unknown,
  municipality: unknown,
  locations: GeographicLocation[],
): { region: string; province: string; municipality: string } | string {
  if (region !== BARMM_REGION) return "Users must be assigned to the BARMM region.";
  if (!creatableLevels(actor).includes(level)) {
    return "You cannot assign a user to an equal or higher access level.";
  }
  const provinceName = typeof province === "string" ? province.trim() : "";
  const municipalityName = typeof municipality === "string" ? municipality.trim() : "";
  if (actor.level === "provincial" && provinceName !== actor.province) {
    return "You can only manage users in your assigned province.";
  }
  if (actor.level === "municipal"
    && (provinceName !== actor.province || municipalityName !== actor.municipality)) {
    return "You can only manage users in your assigned municipality.";
  }
  const provinceLocation = locations.find((location) => location.province === provinceName);
  if (level === "regional") {
    return "Regional users cannot be created or assigned by this form.";
  }
  if (!provinceLocation) return "Choose a province in the current report.";
  if (level === "provincial") {
    return { region: BARMM_REGION, province: provinceName, municipality: "" };
  }
  if (!municipalityName || !provinceLocation.municipalities.some(
    (location) => location.municipality === municipalityName,
  )) {
    return "Choose a municipality within the selected province.";
  }
  return { region: BARMM_REGION, province: provinceName, municipality: municipalityName };
}

function scopedAnalysis(analysis: Analysis, user: StoredUser): Analysis {
  if (user.level === "regional") {
    return {
      ...analysis,
      columns: analysis.columns.map(({ name }) => ({ name, kind: "empty", filled: 0, missing: 0, unique: 0 })),
      domainAnalytics: {
        ...analysis.domainAnalytics,
        locationPreviews: undefined,
        registrationsByLocation: undefined,
      },
    };
  }

  const scopePath = user.level === "municipal"
    ? [user.province!, user.municipality!]
    : [user.province!];
  const scopeKey = JSON.stringify(scopePath);
  const domain = analysis.domainAnalytics;
  const summaries: NonNullable<Analysis["domainAnalytics"]>["summaries"] = {};
  for (const [key, summary] of Object.entries(domain?.summaries ?? {})) {
    if (key === "[]") continue;
    let pathParts: unknown;
    try {
      pathParts = JSON.parse(key);
    } catch {
      continue;
    }
    if (Array.isArray(pathParts) && scopePath.every((part, index) => pathParts[index] === part)) {
      summaries[key] = summary;
    }
  }
  const scopeSummary = domain?.summaries[scopeKey];
  if (scopeSummary) summaries["[]"] = scopeSummary;

  const locations = (domain?.locations ?? [])
    .filter((location) => location.province === user.province)
    .map((location) => user.level === "municipal"
      ? {
          ...location,
          municipalities: location.municipalities.filter(
            (municipality) => municipality.municipality === user.municipality,
          ),
        }
      : location);
  const registrations = domain?.registrationsByLocation?.[scopeKey];
  const preview = domain?.locationPreviews?.[scopeKey] ?? [];
  const safeSummary = scopeSummary;
  const scopedDomain = domain
    ? {
        ...domain,
        locations,
        summaries,
        registrations: registrations ?? [],
        registrationListShared: registrations !== undefined,
        locationPreviews: undefined,
        registrationsByLocation: undefined,
      }
    : undefined;

  return {
    ...analysis,
    fileName: "Shared report",
    sheetName: "Scoped data",
    rowCount: safeSummary?.records ?? 0,
    columns: analysis.columns.map(({ name }) => ({ name, kind: "empty", filled: 0, missing: 0, unique: 0 })),
    preview,
    ...(scopedDomain ? { domainAnalytics: scopedDomain } : {}),
  };
}

app.use(express.json());
app.use(cookieParser());
app.use(session({
  name: "sheetinsight.sid",
  secret: sessionSecret || crypto.randomBytes(32).toString("hex"),
  store: mysqlSessionStore,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 8 * 60 * 60 * 1000,
  },
}));
app.use("/api", (request, _response, next) => {
  const userId = request.session.userId;
  if (!userId) {
    next();
    return;
  }
  void findUserById(userId).then((user) => {
    request.authenticatedUser = user
      && user.isActive === true
      && hasJurisdiction(user)
      && (request.session.userVersion ?? 0) === user.sessionVersion
      ? user
      : undefined;
    next();
  }).catch(next);
});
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

app.get("/api/report", requireAuth, asyncHandler(async (request, response) => {
  const user = findSessionUser(request)!;
  try {
    await recordAuditLog(user, "report_viewed");
  } catch (logError) {
    console.error("Could not save the report-view audit event.", logError);
    response.status(500).json({ error: "The report could not be opened because its audit event could not be saved." });
    return;
  }
  const latestAnalysis = await getLatestAnalysis();
  response.json({ analysis: latestAnalysis ? scopedAnalysis(latestAnalysis, user) : null });
}));

app.post("/api/audit-events", requireAuth, userAuditEventRateLimit, asyncHandler(async (request, response) => {
  const action = request.body?.action;
  if (typeof action !== "string" || !userAuditActions.has(action)) {
    response.status(400).json({ error: "Choose a supported activity to record." });
    return;
  }
  let details = "";
  if (action === "registration_exported") {
    const count = request.body?.count;
    if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0 || count > 10_000_000) {
      response.status(400).json({ error: "Choose a valid exported registration count." });
      return;
    }
    details = `unique-rsbsa-registrations.csv · ${count} registrations exported`;
  } else if (action === "registration_copied") {
    details = "Registration table content copied";
  } else if (action === "public_link_copied") {
    details = "Public share URL copied";
  }
  try {
    await recordAuditLog(findSessionUser(request)!, action, undefined, details);
  } catch (logError) {
    console.error("Could not save a user activity audit event.", logError);
    response.status(500).json({ error: "The activity could not be recorded." });
    return;
  }
  response.json({ success: true });
}));

app.get("/api/admin/logs", requireRegional, asyncHandler(async (request, response) => {
  const search = typeof request.query.search === "string" ? request.query.search.trim().slice(0, 100) : "";
  const requestedPage = typeof request.query.page === "string" ? Number(request.query.page) : 1;
  const requestedPageSize = typeof request.query.pageSize === "string" ? Number(request.query.pageSize) : defaultAuditLogPageSize;
  const pageSize = auditLogPageSizes.has(requestedPageSize) ? requestedPageSize : defaultAuditLogPageSize;
  const countResult = await getAuditLogs(search, 1, 1);
  const pageCount = Math.max(1, Math.ceil(countResult.total / pageSize));
  const page = Number.isSafeInteger(requestedPage)
    ? Math.min(Math.max(1, requestedPage), pageCount)
    : 1;
  const { logs } = await getAuditLogs(search, page, pageSize);
  response.setHeader("Cache-Control", "no-store");
  response.json({
    logs,
    page,
    pageSize,
    pageCount,
    total: countResult.total,
    search,
  });
}));

app.get("/api/admin/logs/export", requireRegional, asyncHandler(async (request, response) => {
  const search = typeof request.query.search === "string" ? request.query.search.trim().slice(0, 100) : "";
  const matchingLogs = await getAuditLogsForExport(search);
  try {
    await recordAuditLog(
      findSessionUser(request)!,
      "audit_logs_exported",
      undefined,
      `audit-logs.csv · ${matchingLogs.length} events exported`,
    );
  } catch (logError) {
    console.error("Could not save the audit-log export event.", logError);
    response.status(500).json({ error: "The audit logs could not be exported because the export event could not be recorded." });
    return;
  }
  const rows = [
    ["Timestamp", "User", "Username", "Access level", "Location scope", "Action", "Target username", "Details"],
    ...matchingLogs.map((entry) => [
      entry.timestamp,
      entry.actorName,
      entry.actorUsername,
      entry.actorLevel,
      entry.actorScope,
      entry.action,
      entry.targetUsername,
      entry.details,
    ]),
  ];
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Content-Disposition", 'attachment; filename="audit-logs.csv"');
  response.type("text/csv; charset=utf-8");
  response.send(`\uFEFF${rows.map((row) => row.map(auditCsvField).join(",")).join("\r\n")}`);
}));

app.get("/api/share", requireRegional, asyncHandler(async (_request, response) => {
  const [latestAnalysis, share] = await Promise.all([getLatestAnalysis(), getPublicShare()]);
  const availableColumns = new Set(latestAnalysis?.columns.map((column) => column.name) ?? []);
  response.json({
    reportAvailable: latestAnalysis !== null,
    url: share.token ? `/share/${share.token}` : null,
    columns: [...availableColumns],
    previewColumns: (share.previewColumns ?? []).filter((column) => availableColumns.has(column)),
  });
}));

app.post("/api/share", requireRegional, asyncHandler(async (request, response) => {
  const latestAnalysis = await getLatestAnalysis();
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
  const shareToken = crypto.randomBytes(32).toString("base64url");
  await savePublicShare({ token: shareToken, previewColumns: selectedColumns });
  await recordAuditLog(
    findSessionUser(request)!,
    "public_share_created",
    undefined,
    `${selectedColumns.length} preview field${selectedColumns.length === 1 ? "" : "s"} selected`,
  );
  response.status(201).json({ url: `/share/${shareToken}` });
}));

app.delete("/api/share", requireRegional, asyncHandler(async (request, response) => {
  await savePublicShare({ token: undefined, previewColumns: [] });
  await recordAuditLog(findSessionUser(request)!, "public_share_revoked");
  response.json({ success: true });
}));

app.get("/api/public/report/:token", asyncHandler(async (request, response) => {
  const providedToken = typeof request.params.token === "string" ? request.params.token : "";
  const [latestAnalysis, share] = await Promise.all([getLatestAnalysis(), getPublicShare()]);
  const validToken = share.token
    && providedToken.length === share.token.length
    && crypto.timingSafeEqual(Buffer.from(providedToken), Buffer.from(share.token));
  if (!validToken || !latestAnalysis) {
    response.status(404).json({ error: "This public report is unavailable." });
    return;
  }
  response.setHeader("Cache-Control", "no-store");
  const availableColumns = new Set(latestAnalysis.columns.map((column) => column.name));
  const previewColumns = (share.previewColumns ?? []).filter((column) => availableColumns.has(column));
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
}));

app.post("/api/login", loginRateLimit, asyncHandler(async (request, response) => {
  const username = typeof request.body?.username === "string" ? request.body.username.trim() : "";
  const password = typeof request.body?.password === "string" ? request.body.password : "";
  const user = await findUserByUsername(username);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    response.status(401).json({ error: "Invalid username or password." });
    return;
  }
  if (user.isActive !== true || !hasJurisdiction(user)) {
    response.status(403).json({ error: "This account is inactive or still needs a level and location assignment. Contact your regional administrator." });
    return;
  }
  await new Promise<void>((resolve, reject) => {
    request.session.regenerate((error) => error ? reject(error) : resolve());
  });
  request.session.userId = user.id;
  request.session.userVersion = user.sessionVersion;
  try {
    await recordAuditLog(user, "login_success");
  } catch (logError) {
    console.error("Could not save the successful-login audit event.", logError);
    await new Promise<void>((resolve, reject) => {
      request.session.destroy((destroyError) => destroyError ? reject(destroyError) : resolve());
    });
    response.status(500).json({ error: "Sign-in could not be completed because the audit log could not be saved." });
    return;
  }
  response.json({ user: publicUser(user) });
}));

app.post("/api/logout", requireAuth, asyncHandler(async (request, response) => {
  const actor = findSessionUser(request)!;
  await new Promise<void>((resolve, reject) => {
    request.session.destroy((error) => error ? reject(error) : resolve());
  });
  response.clearCookie("sheetinsight.sid");
  try {
    await recordAuditLog(actor, "logout");
  } catch (logError) {
    console.error("Could not save the logout audit event.", logError);
    response.status(500).json({ error: "You are signed out, but the logout audit event could not be saved." });
    return;
  }
  response.json({ success: true });
}));

app.get("/api/users/options", requireUserManager, asyncHandler(async (request, response) => {
  const actor = findSessionUser(request)!;
  const latestAnalysis = await getLatestAnalysis();
  response.json({
    region: BARMM_REGION,
    levels: creatableLevels(actor),
    locations: scopedLocations(actor, userLocations(latestAnalysis)),
  });
}));

app.get("/api/users", requireUserManager, asyncHandler(async (request, response) => {
  const actor = findSessionUser(request)!;
  const users = await listUsers();
  response.json(users.filter((user) => isWithinUserScope(actor, user)).map((user) => ({
    ...publicUser(user),
    canManage: canManageTarget(actor, user),
  })));
}));

app.post("/api/users", requireUserManager, asyncHandler(async (request, response) => {
  const actor = findSessionUser(request)!;
  const username = typeof request.body?.username === "string" ? request.body.username.trim() : "";
  const password = typeof request.body?.password === "string" ? request.body.password : "";
  const firstName = typeof request.body?.firstName === "string" ? request.body.firstName.trim() : "";
  const middleName = typeof request.body?.middleName === "string" ? request.body.middleName.trim() : "";
  const lastName = typeof request.body?.lastName === "string" ? request.body.lastName.trim() : "";
  const level = request.body?.level as UserLevel;
  const isActive = request.body?.isActive !== false;
  if (username.length < 2 || username.length > 50) {
    response.status(400).json({ error: "Username must be 2 to 50 characters." });
    return;
  }
  if (password.length < 8) {
    response.status(400).json({ error: "Password must be at least 8 characters." });
    return;
  }
  if (!firstName || firstName.length > 100 || !lastName || lastName.length > 100 || middleName.length > 100) {
    response.status(400).json({ error: "Enter a first name and last name (100 characters maximum per name)." });
    return;
  }
  if (!["regional", "provincial", "municipal"].includes(level)) {
    response.status(400).json({ error: "Choose a valid user level." });
    return;
  }
  if (typeof request.body?.isActive !== "undefined" && typeof request.body.isActive !== "boolean") {
    response.status(400).json({ error: "Choose a valid account status." });
    return;
  }
  const locations = userLocations(await getLatestAnalysis());
  const assignment = validateAssignment(
    actor,
    level,
    request.body?.region,
    request.body?.province,
    request.body?.municipality,
    locations,
  );
  if (typeof assignment === "string") {
    response.status(400).json({ error: assignment });
    return;
  }
  if (await findUserByUsername(username)) {
    response.status(409).json({ error: "That username is already in use." });
    return;
  }
  const user: StoredUser = {
    id: crypto.randomUUID(),
    username,
    passwordHash: hashPassword(password),
    role: "user",
    createdAt: new Date().toISOString(),
    sessionVersion: 0,
    firstName,
    middleName,
    lastName,
    level,
    region: assignment.region,
    province: assignment.province,
    municipality: assignment.municipality,
    isActive,
  };
  try {
    await createUser(user);
  } catch (error) {
    if (isDuplicateUsernameError(error)) {
      response.status(409).json({ error: "That username is already in use." });
      return;
    }
    throw error;
  }
  await recordAuditLog(
    actor,
    "user_created",
    user,
    `${level} · ${assignment.province || BARMM_REGION}${assignment.municipality ? ` · ${assignment.municipality}` : ""}`,
  );
  response.status(201).json(publicUser(user));
}));

app.patch("/api/users/:id", requireUserManager, asyncHandler(async (request, response) => {
  const actor = findSessionUser(request)!;
  const userId = request.params.id;
  const user = typeof userId === "string" ? await findUserById(userId) : undefined;
  if (!user) {
    response.status(404).json({ error: "User not found." });
    return;
  }
  const selfEdit = actor.id === user.id;
  if (!selfEdit && !canManageTarget(actor, user)) {
    response.status(403).json({ error: "You cannot manage this user." });
    return;
  }

  const username = typeof request.body?.username === "string" ? request.body.username.trim() : user.username;
  const firstName = typeof request.body?.firstName === "string" ? request.body.firstName.trim() : user.firstName ?? "";
  const middleName = typeof request.body?.middleName === "string" ? request.body.middleName.trim() : user.middleName ?? "";
  const lastName = typeof request.body?.lastName === "string" ? request.body.lastName.trim() : user.lastName ?? "";
  const levelValue = request.body?.level ?? user.level;
  const level = ["regional", "provincial", "municipal"].includes(levelValue) ? levelValue as UserLevel : null;
  const region = request.body?.region ?? user.region ?? BARMM_REGION;
  const province = request.body?.province ?? user.province ?? "";
  const municipality = request.body?.municipality ?? user.municipality ?? "";
  const isActive = typeof request.body?.isActive === "boolean" ? request.body.isActive : user.isActive === true;
  const password = typeof request.body?.password === "string" ? request.body.password : "";

  if (username.length < 2 || username.length > 50) {
    response.status(400).json({ error: "Username must be 2 to 50 characters." });
    return;
  }
  if (!firstName || firstName.length > 100 || !lastName || lastName.length > 100 || middleName.length > 100) {
    response.status(400).json({ error: "Enter a first name and last name (100 characters maximum per name)." });
    return;
  }
  if (request.body?.isActive !== undefined && typeof request.body.isActive !== "boolean") {
    response.status(400).json({ error: "Choose a valid account status." });
    return;
  }
  if (!level) {
    response.status(400).json({ error: "Choose a valid user level." });
    return;
  }
  const locations = userLocations(await getLatestAnalysis());
  const assignment = selfEdit
    ? level === user.level
      && region === (user.region ?? "")
      && province === (user.province ?? "")
      && municipality === (user.municipality ?? "")
      && isActive === true
      ? {
          region: user.region ?? BARMM_REGION,
          province: user.province ?? "",
          municipality: user.municipality ?? "",
        }
      : "You can only update your name, username, or password."
    : validateAssignment(actor, level, region, province, municipality, locations);
  if (typeof assignment === "string") {
    response.status(400).json({ error: assignment });
    return;
  }
  if (isActive && !assignment.region) {
    response.status(400).json({ error: "Active users must have a valid location assignment." });
    return;
  }
  if (password && password.length < 8) {
    response.status(400).json({ error: "Password must be at least 8 characters." });
    return;
  }
  const existingUser = await findUserByUsername(username);
  if (existingUser && existingUser.id !== user.id) {
    response.status(409).json({ error: "That username is already in use." });
    return;
  }

  const invalidateSessions = user.username !== username
    || user.level !== level
    || user.region !== assignment.region
    || user.province !== assignment.province
    || user.municipality !== assignment.municipality
    || user.isActive !== isActive
    || password.length > 0;
  const selfCredentialChange = selfEdit && (user.username !== username || password.length > 0);
  user.username = username;
  user.firstName = firstName;
  user.middleName = middleName;
  user.lastName = lastName;
  user.level = level;
  user.region = assignment.region;
  user.province = assignment.province;
  user.municipality = assignment.municipality;
  user.isActive = isActive;
  user.role = level === "regional" ? "admin" : "user";
  if (password) user.passwordHash = hashPassword(password);
  if (invalidateSessions) user.sessionVersion = (user.sessionVersion ?? 0) + 1;
  try {
    await saveUser(user);
  } catch (error) {
    if (isDuplicateUsernameError(error)) {
      response.status(409).json({ error: "That username is already in use." });
      return;
    }
    throw error;
  }
  await recordAuditLog(
    actor,
    "user_updated",
    user,
    `${level} · ${assignment.province || BARMM_REGION}${assignment.municipality ? ` · ${assignment.municipality}` : ""} · ${isActive ? "active" : "inactive"}`,
  );
  if (selfCredentialChange) {
    await new Promise<void>((resolve, reject) => {
      request.session.regenerate((error) => error ? reject(error) : resolve());
    });
    request.session.userId = user.id;
    request.session.userVersion = user.sessionVersion;
  }
  response.json(publicUser(user));
}));

app.delete("/api/users/:id", requireUserManager, asyncHandler(async (request, response) => {
  const actor = findSessionUser(request)!;
  const userId = request.params.id;
  const user = typeof userId === "string" ? await findUserById(userId) : undefined;
  if (!user) {
    response.status(404).json({ error: "User not found." });
    return;
  }
  if (!canManageTarget(actor, user)) {
    response.status(403).json({ error: "You cannot manage this user." });
    return;
  }
  await deleteUser(user.id);
  await recordAuditLog(actor, "user_deleted", user);
  response.json({ success: true });
}));

app.post("/api/analyze", requireRegional, asyncHandler(async (request, response) => {
  const uploadError = await new Promise<unknown>((resolve) => {
    upload.single("file")(request, response, resolve);
  });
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

  let analysis: Analysis;
  try {
    const sheet = typeof request.query.sheet === "string" ? request.query.sheet : undefined;
    analysis = analyzeWorkbook(file.buffer, file.originalname, sheet);
  } catch (error) {
    response.status(400).json({
      error: error instanceof Error ? error.message : "The file could not be analyzed.",
    });
    return;
  }
  await saveLatestAnalysis(analysis);
  try {
    await recordAuditLog(
      findSessionUser(request)!,
      "report_uploaded",
      undefined,
      `${analysis.rowCount} rows analyzed`,
    );
  } catch (logError) {
    console.error("Could not save the report-upload audit event.", logError);
    response.status(500).json({ error: "The report was saved, but its audit event could not be recorded." });
    return;
  }
  response.json(scopedAnalysis(analysis, findSessionUser(request)!));
}));

app.use((error: unknown, _request: express.Request, response: express.Response, _next: express.NextFunction) => {
  console.error("Unhandled API error.", error);
  if (!response.headersSent) response.status(500).json({ error: "An unexpected server error occurred." });
});

const server = app.listen(port, () => {
  console.log(`Sheet Insight is running at http://localhost:${port}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    server.close(() => {
      mysqlSessionStore.close();
      void closeDatabase().catch((error: unknown) => {
        console.error("Could not close the MySQL connection pool.", error);
        process.exitCode = 1;
      });
    });
  });
}