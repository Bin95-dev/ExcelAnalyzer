import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { closeDatabase, findUserByUsername, initializeDatabase, saveUser } from "../src/mysql-database.js";

const projectDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dataDirectory = path.resolve(process.env.DATA_DIRECTORY ?? path.join(projectDirectory, "data"));
const username = process.argv[2] ?? process.env.ADMIN_USERNAME ?? "admin";

await initializeDatabase(dataDirectory);
try {
  const admin = await findUserByUsername(username);
  if (!admin || admin.role !== "admin" || admin.level !== "regional") {
    throw new Error(`Regional administrator account "${username}" was not found.`);
  }

  const password = crypto.randomBytes(18).toString("base64url");
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  admin.passwordHash = `${salt}:${hash}`;
  admin.sessionVersion += 1;
  await saveUser(admin);

  console.log(`New password for ${admin.username}: ${password}`);
} finally {
  await closeDatabase();
}
