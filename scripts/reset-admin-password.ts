import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

interface StoredUser {
  id: string;
  username: string;
  passwordHash: string;
  role: "admin" | "user";
  createdAt: string;
  sessionVersion?: number;
}

const projectDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dataDirectory = path.resolve(process.env.DATA_DIRECTORY ?? path.join(projectDirectory, "data"));
const usersFile = path.join(dataDirectory, "users.json");
const username = process.argv[2] ?? process.env.ADMIN_USERNAME ?? "admin";

if (!fs.existsSync(usersFile)) {
  throw new Error(`User data file not found: ${usersFile}`);
}

const users = JSON.parse(fs.readFileSync(usersFile, "utf8")) as StoredUser[];
const admin = users.find((user) => user.role === "admin" && user.username.toLowerCase() === username.toLowerCase());
if (!admin) {
  throw new Error(`Administrator account "${username}" was not found.`);
}

const password = crypto.randomBytes(18).toString("base64url");
const salt = crypto.randomBytes(16).toString("hex");
const hash = crypto.scryptSync(password, salt, 64).toString("hex");
admin.passwordHash = `${salt}:${hash}`;
admin.sessionVersion = (admin.sessionVersion ?? 0) + 1;

const temporaryFile = `${usersFile}.${crypto.randomUUID()}.tmp`;
fs.writeFileSync(temporaryFile, JSON.stringify(users, null, 2), { mode: 0o600 });
fs.renameSync(temporaryFile, usersFile);

console.log(`New password for ${admin.username}: ${password}`);
