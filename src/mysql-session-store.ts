import session from "express-session";
import type { Pool, RowDataPacket } from "mysql2/promise";

interface SessionRow extends RowDataPacket {
  expires_at: number;
  session_data: string;
}

function expiryTime(sessionData: session.SessionData): number {
  const expires = sessionData.cookie.expires;
  if (expires) {
    const time = expires instanceof Date ? expires.getTime() : new Date(expires).getTime();
    if (Number.isFinite(time)) return time;
  }
  return Date.now() + (sessionData.cookie.maxAge ?? 8 * 60 * 60 * 1000);
}

export class MySQLSessionStore extends session.Store {
  private readonly cleanupTimer: NodeJS.Timeout;

  constructor(private readonly pool: Pool) {
    super();
    this.on("error", (error: unknown) => console.error("MySQL session store error.", error));
    this.cleanupTimer = setInterval(() => {
      void this.pool.execute("DELETE FROM app_sessions WHERE expires_at <= ?", [Date.now()])
        .catch((error: unknown) => this.emit("error", error));
    }, 15 * 60 * 1000);
    this.cleanupTimer.unref();
  }

  override get(
    sessionId: string,
    callback: (error: unknown, sessionData?: session.SessionData | null) => void,
  ): void {
    void this.pool.execute<SessionRow[]>(
      "SELECT expires_at, session_data FROM app_sessions WHERE session_id = ?",
      [sessionId],
    ).then(async ([rows]) => {
      const row = rows[0];
      if (!row) {
        callback(null, null);
        return;
      }
      if (Number(row.expires_at) <= Date.now()) {
        await this.pool.execute("DELETE FROM app_sessions WHERE session_id = ?", [sessionId]);
        callback(null, null);
        return;
      }
      callback(null, JSON.parse(row.session_data) as session.SessionData);
    }).catch((error: unknown) => callback(error));
  }

  override set(
    sessionId: string,
    sessionData: session.SessionData,
    callback?: (error?: unknown) => void,
  ): void {
    void this.pool.execute(
      `INSERT INTO app_sessions (session_id, expires_at, session_data)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE expires_at = VALUES(expires_at), session_data = VALUES(session_data)`,
      [sessionId, expiryTime(sessionData), JSON.stringify(sessionData)],
    ).then(() => callback?.()).catch((error: unknown) => callback?.(error));
  }

  override destroy(sessionId: string, callback?: (error?: unknown) => void): void {
    void this.pool.execute("DELETE FROM app_sessions WHERE session_id = ?", [sessionId])
      .then(() => callback?.())
      .catch((error: unknown) => callback?.(error));
  }

  override touch(
    sessionId: string,
    sessionData: session.SessionData,
    callback?: (error?: unknown) => void,
  ): void {
    void this.pool.execute(
      "UPDATE app_sessions SET expires_at = ? WHERE session_id = ?",
      [expiryTime(sessionData), sessionId],
    ).then(() => callback?.()).catch((error: unknown) => {
      this.emit("error", error);
      callback?.(error);
    });
  }

  close(): void {
    clearInterval(this.cleanupTimer);
  }
}
