import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import mysql, {
  type Pool,
  type RowDataPacket,
} from "mysql2/promise";
import type { Analysis } from "./analyzer.js";
import type { AuditLogEntry, StoredPublicShare, StoredUser, UserLevel } from "./models.js";

interface UserRow extends RowDataPacket {
  id: string;
  username: string;
  password_hash: string;
  role: "admin" | "user";
  created_at: string;
  session_version: number;
  first_name: string;
  middle_name: string;
  last_name: string;
  level: UserLevel | null;
  region: string | null;
  province: string | null;
  municipality: string | null;
  is_active: number | null;
}

interface AppStateRow extends RowDataPacket {
  latest_analysis: unknown;
  public_share_token: string | null;
  public_preview_columns: unknown;
}

interface AuditLogRow extends RowDataPacket {
  id: string;
  timestamp: string;
  actor_name: string;
  actor_username: string;
  actor_level: string;
  actor_scope: string;
  action: string;
  target_username: string;
  details: string;
}

let pool: Pool | null = null;

function getPool(): Pool {
  if (!pool) throw new Error("The MySQL database has not been initialized.");
  return pool;
}

function mysqlDate(value: string): string {
  return new Date(value).toISOString().slice(0, 23).replace("T", " ");
}

function userFromRow(row: UserRow): StoredUser {
  const createdAt = row.created_at.includes("T")
    ? new Date(row.created_at).toISOString()
    : new Date(`${row.created_at.replace(" ", "T")}Z`).toISOString();
  return {
    id: row.id,
    username: row.username,
    passwordHash: row.password_hash,
    role: row.role,
    createdAt,
    sessionVersion: row.session_version,
    firstName: row.first_name,
    middleName: row.middle_name,
    lastName: row.last_name,
    level: row.level ?? undefined,
    region: row.region ?? undefined,
    province: row.province ?? undefined,
    municipality: row.municipality ?? undefined,
    isActive: row.is_active === null ? undefined : Boolean(row.is_active),
  };
}

function parseJson<T>(value: unknown, description: string): T | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      throw new Error(`The ${description} JSON in MySQL is invalid.`);
    }
  }
  return value as T;
}

function parseLegacyJson<T>(filePath: string): T | null {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8")) as T;
  } catch {
    throw new Error(`Could not read legacy data file: ${path.basename(filePath)}.`);
  }
}

function migrateLegacyUser(user: StoredUser): StoredUser {
  const migrated: StoredUser = {
    ...user,
    firstName: user.firstName ?? "",
    middleName: user.middleName ?? "",
    lastName: user.lastName ?? "",
    sessionVersion: user.sessionVersion ?? 0,
  };
  if (!migrated.level && migrated.role === "admin") {
    migrated.level = "regional";
    migrated.region = "BARMM";
    migrated.isActive = true;
  } else if (!migrated.level && migrated.isActive !== false) {
    migrated.isActive = false;
  }
  if (migrated.level && !migrated.region) migrated.region = "BARMM";
  return migrated;
}

function auditLogFromLegacy(value: Partial<AuditLogEntry>): AuditLogEntry {
  return {
    id: value.id || crypto.randomUUID(),
    timestamp: value.timestamp || new Date().toISOString(),
    actorName: value.actorName || value.actorUsername || "Unknown user",
    actorUsername: value.actorUsername || "",
    actorLevel: value.actorLevel || "unassigned",
    actorScope: value.actorScope || "",
    action: value.action || "legacy_event",
    targetUsername: value.targetUsername || "",
    details: value.details || "",
  };
}

const schemaStatements = [
  `CREATE TABLE IF NOT EXISTS app_users (
    id CHAR(36) NOT NULL PRIMARY KEY,
    username VARCHAR(50) NOT NULL,
    username_key VARCHAR(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    password_hash VARCHAR(256) NOT NULL,
    role VARCHAR(16) NOT NULL,
    created_at DATETIME(3) NOT NULL,
    session_version INT UNSIGNED NOT NULL DEFAULT 0,
    first_name VARCHAR(100) NOT NULL DEFAULT '',
    middle_name VARCHAR(100) NOT NULL DEFAULT '',
    last_name VARCHAR(100) NOT NULL DEFAULT '',
    level VARCHAR(16) NULL,
    region VARCHAR(64) NULL,
    province VARCHAR(128) NULL,
    municipality VARCHAR(128) NULL,
    is_active BOOLEAN NULL,
    UNIQUE KEY uq_app_users_username_key (username_key),
    KEY idx_app_users_jurisdiction (level, region, province, municipality)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
  `CREATE TABLE IF NOT EXISTS app_state (
    id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
    latest_analysis JSON NULL,
    public_share_token VARCHAR(128) NULL,
    public_preview_columns JSON NULL,
    legacy_imported BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
      ON UPDATE CURRENT_TIMESTAMP(3)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
  `CREATE TABLE IF NOT EXISTS audit_logs (
    id CHAR(36) NOT NULL PRIMARY KEY,
    created_at DATETIME(3) NOT NULL,
    actor_name VARCHAR(302) NOT NULL,
    actor_username VARCHAR(50) NOT NULL,
    actor_level VARCHAR(16) NOT NULL,
    actor_scope VARCHAR(260) NOT NULL,
    action VARCHAR(64) NOT NULL,
    target_username VARCHAR(50) NOT NULL,
    details VARCHAR(300) NOT NULL,
    KEY idx_audit_logs_created_at (created_at, id),
    KEY idx_audit_logs_actor (actor_username, created_at),
    KEY idx_audit_logs_action (action, created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
  `CREATE TABLE IF NOT EXISTS app_sessions (
    session_id VARCHAR(128) NOT NULL PRIMARY KEY,
    expires_at BIGINT UNSIGNED NOT NULL,
    session_data MEDIUMTEXT NOT NULL,
    KEY idx_app_sessions_expires_at (expires_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
];

export async function initializeDatabase(dataDirectory: string): Promise<Pool> {
  if (pool) return pool;
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("Set DATABASE_URL to connect to the managed MySQL database.");
  const url = new URL(databaseUrl);
  if (url.protocol !== "mysql:") throw new Error("DATABASE_URL must use the mysql:// scheme.");
  if (["host", "hostname", "db-host", "your-host"].includes(url.hostname.toLowerCase())) {
    throw new Error(
      "DATABASE_URL still uses a placeholder host. Replace it with the hostname provided by your MySQL provider (or localhost for a local database).",
    );
  }
  const connectionLimit = Number(process.env.DB_POOL_SIZE ?? 10);
  if (!Number.isInteger(connectionLimit) || connectionLimit < 1 || connectionLimit > 100) {
    throw new Error("DB_POOL_SIZE must be an integer from 1 to 100.");
  }
  const sslCaPath = process.env.MYSQL_SSL_CA;
  const isLocalDatabase = ["localhost", "127.0.0.1", "::1", "[::1]"]
    .includes(url.hostname.toLowerCase());
  const databasePool = mysql.createPool({
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.slice(1)),
    waitForConnections: true,
    connectionLimit,
    queueLimit: 100,
    timezone: "Z",
    dateStrings: true,
    ssl: sslCaPath
      ? { ca: fs.readFileSync(sslCaPath, "utf8"), rejectUnauthorized: true }
      : process.env.MYSQL_SSL === "true" || process.env.NODE_ENV === "production"
        ? { rejectUnauthorized: true }
        : undefined,
    allowPublicKeyRetrieval: isLocalDatabase && process.env.NODE_ENV !== "production",
  });
  pool = databasePool;
  try {
    await databasePool.query("SELECT 1");
    await databasePool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name VARCHAR(100) NOT NULL PRIMARY KEY,
      applied_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    const [migrations] = await databasePool.execute<RowDataPacket[]>(
      "SELECT name FROM schema_migrations WHERE name = ?",
      ["001_initial_schema"],
    );
    if (!migrations.length) {
      for (const statement of schemaStatements) await databasePool.query(statement);
      await databasePool.execute(
        "INSERT IGNORE INTO schema_migrations (name) VALUES (?)",
        ["001_initial_schema"],
      );
    }
    await databasePool.execute(
      "INSERT IGNORE INTO app_state (id, public_preview_columns, legacy_imported) VALUES (1, JSON_ARRAY(), FALSE)",
    );
    await importLegacyData(dataDirectory);
    await ensureInitialAdmin();
    return databasePool;
  } catch (error) {
    pool = null;
    await databasePool.end().catch((closeError: unknown) => {
      console.error("Could not close the MySQL pool after initialization failed.", closeError);
    });
    throw error;
  }
}

async function importLegacyData(dataDirectory: string): Promise<void> {
  const legacyUsers = parseLegacyJson<StoredUser[]>(path.join(dataDirectory, "users.json"));
  const legacyAnalysis = parseLegacyJson<Analysis>(path.join(dataDirectory, "latest-analysis.json"));
  const legacyShare = parseLegacyJson<StoredPublicShare>(path.join(dataDirectory, "public-share.json"));
  const legacyLogs = parseLegacyJson<Partial<AuditLogEntry>[]>(path.join(dataDirectory, "audit-logs.json"));
  const legacyAnalysisJson = legacyAnalysis ? JSON.stringify(legacyAnalysis) : null;
  if (legacyUsers !== null && !Array.isArray(legacyUsers)) {
    throw new Error("Legacy users.json must contain a JSON array.");
  }
  if (legacyLogs !== null && !Array.isArray(legacyLogs)) {
    throw new Error("Legacy audit-logs.json must contain a JSON array.");
  }
  if (legacyAnalysisJson) {
    const [packetRows] = await getPool().query<RowDataPacket[]>(
      "SELECT @@GLOBAL.max_allowed_packet AS max_allowed_packet",
    );
    const maxAllowedPacket = Number(packetRows[0]?.max_allowed_packet ?? 0);
    const requiredPacketSize = Buffer.byteLength(legacyAnalysisJson) + 1_048_576;
    if (requiredPacketSize > maxAllowedPacket) {
      throw new Error(
        `The legacy analysis is too large for this MySQL server's max_allowed_packet (${maxAllowedPacket} bytes). Increase max_allowed_packet to at least ${requiredPacketSize} bytes before importing.`,
      );
    }
  }

  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const [stateRows] = await connection.execute<RowDataPacket[]>(
      "SELECT legacy_imported FROM app_state WHERE id = 1 FOR UPDATE",
    );
    if (stateRows[0]?.legacy_imported) {
      await connection.commit();
      return;
    }
    const [userRows] = await connection.execute<RowDataPacket[]>("SELECT COUNT(*) AS count FROM app_users");
    const existingUsers = Number(userRows[0]?.count ?? 0);
    const hasLegacyFiles = legacyUsers !== null || legacyAnalysis !== null || legacyShare !== null || legacyLogs !== null;
    if (existingUsers > 0 && hasLegacyFiles) {
      throw new Error("MySQL already contains users while legacy JSON files remain. Back up the files and complete the one-time import before starting the application.");
    }

    if (legacyUsers) {
      const normalized = legacyUsers.map(migrateLegacyUser);
      const usernames = new Set<string>();
      for (const user of normalized) {
        const key = user.username.toLowerCase();
        if (usernames.has(key)) throw new Error("Legacy users contain duplicate usernames ignoring case.");
        usernames.add(key);
        await insertUser(connection, user);
      }
    }
    if (legacyAnalysis) {
      await connection.execute(
        "UPDATE app_state SET latest_analysis = ?, updated_at = CURRENT_TIMESTAMP(3) WHERE id = 1",
        [legacyAnalysisJson],
      );
    }
    if (legacyShare) {
      await connection.execute(
        "UPDATE app_state SET public_share_token = ?, public_preview_columns = ?, updated_at = CURRENT_TIMESTAMP(3) WHERE id = 1",
        [
          legacyShare.token ?? null,
          JSON.stringify(Array.isArray(legacyShare.previewColumns) ? legacyShare.previewColumns : []),
        ],
      );
    }
    if (legacyLogs?.length) {
      for (const value of legacyLogs.slice(-5000).map(auditLogFromLegacy)) {
        await connection.execute(
          `INSERT IGNORE INTO audit_logs
            (id, created_at, actor_name, actor_username, actor_level, actor_scope, action, target_username, details)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            value.id,
            mysqlDate(value.timestamp),
            value.actorName.slice(0, 302),
            value.actorUsername.slice(0, 50),
            value.actorLevel.slice(0, 16),
            value.actorScope.slice(0, 260),
            value.action.slice(0, 64),
            value.targetUsername.slice(0, 50),
            value.details.slice(0, 300),
          ],
        );
      }
    }
    await connection.execute(
      "UPDATE app_state SET legacy_imported = TRUE, updated_at = CURRENT_TIMESTAMP(3) WHERE id = 1",
    );
    await connection.commit();
  } catch (error) {
    try {
      await connection.rollback();
    } catch (rollbackError) {
      console.error("Could not roll back the legacy-data import transaction.", rollbackError);
    }
    throw error;
  } finally {
    connection.release();
  }
}

async function ensureInitialAdmin(): Promise<void> {
  const [rows] = await getPool().execute<RowDataPacket[]>("SELECT COUNT(*) AS count FROM app_users");
  if (Number(rows[0]?.count ?? 0) > 0) return;
  const username = process.env.ADMIN_USERNAME?.trim() || "admin";
  const generatedPassword = crypto.randomBytes(12).toString("base64url");
  const password = process.env.ADMIN_PASSWORD || generatedPassword;
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  try {
    await insertUser(getPool(), {
      id: crypto.randomUUID(),
      username,
      passwordHash: `${salt}:${hash}`,
      role: "admin",
      createdAt: new Date().toISOString(),
      sessionVersion: 0,
      firstName: "",
      middleName: "",
      lastName: "",
      level: "regional",
      region: "BARMM",
      isActive: true,
    });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ER_DUP_ENTRY") {
      const [currentRows] = await getPool().execute<RowDataPacket[]>("SELECT COUNT(*) AS count FROM app_users");
      if (Number(currentRows[0]?.count ?? 0) > 0) return;
    }
    throw error;
  }
  if (!process.env.ADMIN_PASSWORD) {
    console.log(`Initial admin account: ${username}`);
    console.log(`Initial admin password: ${password}`);
  }
}

async function insertUser(connection: Pool | import("mysql2/promise").PoolConnection, user: StoredUser): Promise<void> {
  await connection.execute(
    `INSERT INTO app_users
      (id, username, username_key, password_hash, role, created_at, session_version,
       first_name, middle_name, last_name, level, region, province, municipality, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      user.id,
      user.username,
      user.username.toLowerCase(),
      user.passwordHash,
      user.role,
      mysqlDate(user.createdAt),
      user.sessionVersion ?? 0,
      user.firstName ?? "",
      user.middleName ?? "",
      user.lastName ?? "",
      user.level ?? null,
      user.region ?? null,
      user.province ?? null,
      user.municipality ?? null,
      typeof user.isActive === "boolean" ? user.isActive : null,
    ],
  );
}

export async function findUserById(id: string): Promise<StoredUser | undefined> {
  const [rows] = await getPool().execute<UserRow[]>("SELECT * FROM app_users WHERE id = ?", [id]);
  return rows[0] ? userFromRow(rows[0]) : undefined;
}

export async function findUserByUsername(username: string): Promise<StoredUser | undefined> {
  const [rows] = await getPool().execute<UserRow[]>(
    "SELECT * FROM app_users WHERE username_key = ?",
    [username.toLowerCase()],
  );
  return rows[0] ? userFromRow(rows[0]) : undefined;
}

export async function listUsers(): Promise<StoredUser[]> {
  const [rows] = await getPool().query<UserRow[]>("SELECT * FROM app_users ORDER BY username_key");
  return rows.map(userFromRow);
}

export async function createUser(user: StoredUser): Promise<void> {
  await insertUser(getPool(), user);
}

export async function saveUser(user: StoredUser): Promise<void> {
  await getPool().execute(
    `UPDATE app_users SET
       username = ?, username_key = ?, password_hash = ?, role = ?,
       session_version = ?, first_name = ?, middle_name = ?, last_name = ?,
       level = ?, region = ?, province = ?, municipality = ?, is_active = ?
     WHERE id = ?`,
    [
      user.username,
      user.username.toLowerCase(),
      user.passwordHash,
      user.role,
      user.sessionVersion ?? 0,
      user.firstName ?? "",
      user.middleName ?? "",
      user.lastName ?? "",
      user.level ?? null,
      user.region ?? null,
      user.province ?? null,
      user.municipality ?? null,
      typeof user.isActive === "boolean" ? user.isActive : null,
      user.id,
    ],
  );
}

export async function deleteUser(id: string): Promise<void> {
  await getPool().execute("DELETE FROM app_users WHERE id = ?", [id]);
}

export async function getLatestAnalysis(): Promise<Analysis | null> {
  const [rows] = await getPool().execute<AppStateRow[]>(
    "SELECT latest_analysis, public_share_token, public_preview_columns FROM app_state WHERE id = 1",
  );
  return parseJson<Analysis>(rows[0]?.latest_analysis, "latest analysis");
}

export async function saveLatestAnalysis(analysis: Analysis): Promise<void> {
  await getPool().execute(
    "UPDATE app_state SET latest_analysis = ?, updated_at = CURRENT_TIMESTAMP(3) WHERE id = 1",
    [JSON.stringify(analysis)],
  );
}

export async function getPublicShare(): Promise<StoredPublicShare> {
  const [rows] = await getPool().execute<AppStateRow[]>(
    "SELECT latest_analysis, public_share_token, public_preview_columns FROM app_state WHERE id = 1",
  );
  const state = rows[0];
  const columns = parseJson<string[]>(state?.public_preview_columns, "public share columns");
  return {
    token: state?.public_share_token ?? undefined,
    previewColumns: Array.isArray(columns) ? columns : [],
  };
}

export async function savePublicShare(share: StoredPublicShare): Promise<void> {
  await getPool().execute(
    "UPDATE app_state SET public_share_token = ?, public_preview_columns = ?, updated_at = CURRENT_TIMESTAMP(3) WHERE id = 1",
    [share.token ?? null, JSON.stringify(share.previewColumns ?? [])],
  );
}

export async function recordAuditLog(entry: AuditLogEntry): Promise<void> {
  await getPool().execute(
    `INSERT INTO audit_logs
      (id, created_at, actor_name, actor_username, actor_level, actor_scope, action, target_username, details)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      entry.id,
      mysqlDate(entry.timestamp),
      entry.actorName.slice(0, 302),
      entry.actorUsername.slice(0, 50),
      entry.actorLevel.slice(0, 16),
      entry.actorScope.slice(0, 260),
      entry.action.slice(0, 64),
      entry.targetUsername.slice(0, 50),
      entry.details.slice(0, 300),
    ],
  );
  await getPool().execute(
    `DELETE FROM audit_logs
     WHERE id NOT IN (
       SELECT id FROM (
         SELECT id FROM audit_logs ORDER BY created_at DESC, id DESC LIMIT 5000
       ) AS retained_audit_logs
     )`,
  );
}

function auditEntryFromRow(row: AuditLogRow): AuditLogEntry {
  const timestamp = row.timestamp.includes("T")
    ? new Date(row.timestamp).toISOString()
    : new Date(`${row.timestamp.replace(" ", "T")}Z`).toISOString();
  return {
    id: row.id,
    timestamp,
    actorName: row.actor_name,
    actorUsername: row.actor_username,
    actorLevel: row.actor_level,
    actorScope: row.actor_scope,
    action: row.action,
    targetUsername: row.target_username,
    details: row.details,
  };
}

export async function getAuditLogs(
  search: string,
  page: number,
  pageSize: number,
): Promise<{ logs: AuditLogEntry[]; total: number }> {
  const whereSql = search
    ? "WHERE LOCATE(?, LOWER(CONCAT_WS(' ', created_at, actor_name, actor_username, actor_level, actor_scope, action, target_username, details))) > 0"
    : "";
  const values = search ? [search.toLowerCase()] : [];
  const [countRows] = await getPool().execute<RowDataPacket[]>(
    `SELECT COUNT(*) AS count FROM audit_logs ${whereSql}`,
    values,
  );
  const total = Number(countRows[0]?.count ?? 0);
  const offset = (page - 1) * pageSize;
  const [rows] = await getPool().execute<AuditLogRow[]>(
    `SELECT id, created_at AS timestamp, actor_name, actor_username, actor_level,
            actor_scope, action, target_username, details
     FROM audit_logs ${whereSql}
     ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
    [...values, pageSize, offset],
  );
  return { logs: rows.map(auditEntryFromRow), total };
}

export async function getAuditLogsForExport(search: string): Promise<AuditLogEntry[]> {
  const whereSql = search
    ? "WHERE LOCATE(?, LOWER(CONCAT_WS(' ', created_at, actor_name, actor_username, actor_level, actor_scope, action, target_username, details))) > 0"
    : "";
  const values = search ? [search.toLowerCase()] : [];
  const [rows] = await getPool().execute<AuditLogRow[]>(
    `SELECT id, created_at AS timestamp, actor_name, actor_username, actor_level,
            actor_scope, action, target_username, details
     FROM audit_logs ${whereSql}
     ORDER BY created_at DESC, id DESC LIMIT 5000`,
    values,
  );
  return rows.map(auditEntryFromRow);
}

export async function closeDatabase(): Promise<void> {
  if (!pool) return;
  const activePool = pool;
  pool = null;
  await activePool.end();
}
