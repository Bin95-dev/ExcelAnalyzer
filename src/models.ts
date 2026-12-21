export type LegacyUserRole = "admin" | "user";
export type UserLevel = "regional" | "provincial" | "municipal";

export interface StoredUser {
  id: string;
  username: string;
  passwordHash: string;
  role: LegacyUserRole;
  createdAt: string;
  sessionVersion: number;
  firstName: string;
  middleName: string;
  lastName: string;
  level?: UserLevel;
  region?: string;
  province?: string;
  municipality?: string;
  isActive?: boolean;
}

export interface StoredPublicShare {
  token?: string;
  previewColumns?: string[];
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actorName: string;
  actorUsername: string;
  actorLevel: string;
  actorScope: string;
  action: string;
  targetUsername: string;
  details: string;
}
