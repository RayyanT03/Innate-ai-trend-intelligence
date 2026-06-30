import crypto from "node:crypto";
import { promisify } from "node:util";
import { getHubStateDb } from "@/lib/hub-state/db";
import { getRequestProtocol, parseSecureCookieOverride } from "@/lib/gate-auth";

const scryptAsync = promisify(crypto.scrypt);
const PASSWORD_KEY_LENGTH = 64;
const SESSION_DAYS = 7;
export const MIN_HUB_PASSWORD_LENGTH = 8;

export const HUB_SESSION_COOKIE = "innate-hub-session";

export type HubUserRole = "admin" | "member";

export interface HubUser {
  id: string;
  email: string;
  name: string;
  role: HubUserRole;
  branchSource: string;
  disabled: boolean;
}

export interface HubUserAdminSummary extends HubUser {
  createdAt: string;
  updatedAt: string;
  activeSessionCount: number;
  totalSessionCount: number;
  overlayCount: number;
  hubOpenCount: number;
  lastSeenAt?: string;
}

interface HubUserRow {
  id: string;
  email: string;
  name: string;
  role: HubUserRole;
  branch_source: string;
  password_hash: string;
  password_salt: string;
  disabled: number;
  created_at?: string;
  updated_at?: string;
  active_session_count?: number;
  total_session_count?: number;
  overlay_count?: number;
  hub_open_count?: number;
  last_seen_at?: string;
}

interface HubSessionRow extends HubUserRow {
  expires_at: string;
  ended_at?: string | null;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function assertValidHubRole(role: HubUserRole): void {
  if (role !== "admin" && role !== "member") {
    throw new Error("role must be admin or member");
  }
}

function assertValidEmail(email: string): void {
  if (!email || !email.includes("@") || email.startsWith("@") || email.endsWith("@")) {
    throw new Error("valid email is required");
  }
}

function rowToUser(row: HubUserRow): HubUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    branchSource: row.branch_source,
    disabled: row.disabled === 1,
  };
}

function rowToAdminSummary(row: HubUserRow): HubUserAdminSummary {
  return {
    ...rowToUser(row),
    createdAt: row.created_at || "",
    updatedAt: row.updated_at || "",
    activeSessionCount: Number(row.active_session_count || 0),
    totalSessionCount: Number(row.total_session_count || 0),
    overlayCount: Number(row.overlay_count || 0),
    hubOpenCount: Number(row.hub_open_count || 0),
    lastSeenAt: row.last_seen_at || undefined,
  };
}

async function derivePasswordHash(password: string, salt: string): Promise<string> {
  const key = (await scryptAsync(password, salt, PASSWORD_KEY_LENGTH)) as Buffer;
  return key.toString("hex");
}

export async function hashHubPassword(password: string): Promise<{
  hash: string;
  salt: string;
}> {
  const salt = crypto.randomBytes(16).toString("hex");
  return {
    hash: await derivePasswordHash(password, salt),
    salt,
  };
}

export async function verifyHubPassword(
  password: string,
  salt: string,
  expectedHash: string
): Promise<boolean> {
  const actualHash = await derivePasswordHash(password, salt);
  const actual = Buffer.from(actualHash, "hex");
  const expected = Buffer.from(expectedHash, "hex");
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

export async function createHubUser(args: {
  email: string;
  password: string;
  name?: string;
  role?: HubUserRole;
  branchSource?: string;
  disabled?: boolean;
}): Promise<HubUser> {
  const email = normalizeEmail(args.email);
  assertValidEmail(email);
  if (!email || !args.password) {
    throw new Error("email and password are required");
  }

  const existing = getHubUserByEmail(email);
  if (existing) {
    throw new Error(
      existing.disabled
        ? "A user with this email already exists but is disabled. Re-enable them or reset their password instead of adding them again."
        : "A user with this email already exists."
    );
  }

  const { hash, salt } = await hashHubPassword(args.password);
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const name = args.name?.trim() || email;
  const role = args.role || "member";
  assertValidHubRole(role);
  const branchSource = args.branchSource || "main";

  try {
    getHubStateDb()
      .prepare(
        `INSERT INTO hub_users (
          id, email, name, role, branch_source, password_hash, password_salt,
          disabled, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        email,
        name,
        role,
        branchSource,
        hash,
        salt,
        args.disabled ? 1 : 0,
        now,
        now
      );
  } catch (error) {
    // Converts the race where a concurrent insert beat the pre-check above.
    if (/unique|constraint/i.test(String((error as Error)?.message))) {
      throw new Error("A user with this email already exists.");
    }
    throw error;
  }

  return {
    id,
    email,
    name,
    role,
    branchSource,
    disabled: Boolean(args.disabled),
  };
}

export function generateTemporaryHubPassword(): string {
  return `Ia-${crypto.randomBytes(12).toString("base64url")}-temp`;
}

export async function createHubUserWithTemporaryPassword(args: {
  email: string;
  name?: string;
  role?: HubUserRole;
  branchSource?: string;
}): Promise<{ user: HubUser; temporaryPassword: string }> {
  const temporaryPassword = generateTemporaryHubPassword();
  const user = await createHubUser({
    email: args.email,
    password: temporaryPassword,
    name: args.name,
    role: args.role || "member",
    branchSource: args.branchSource || "main",
  });
  return { user, temporaryPassword };
}

export async function upsertHubUser(args: {
  email: string;
  password: string;
  name?: string;
  role?: HubUserRole;
  branchSource?: string;
  disabled?: boolean;
}): Promise<HubUser> {
  const email = normalizeEmail(args.email);
  assertValidEmail(email);
  const existing = getHubUserByEmail(email);
  if (!existing) {
    return createHubUser(args);
  }

  const { hash, salt } = await hashHubPassword(args.password);
  const now = new Date().toISOString();
  const role = args.role || existing.role;
  assertValidHubRole(role);
  getHubStateDb()
    .prepare(
      `UPDATE hub_users
       SET name = ?, role = ?, branch_source = ?, password_hash = ?,
           password_salt = ?, disabled = ?, updated_at = ?
       WHERE id = ?`
    )
    .run(
      args.name?.trim() || existing.name,
      role,
      args.branchSource || existing.branchSource,
      hash,
      salt,
      args.disabled ? 1 : 0,
      now,
      existing.id
    );

  return {
    ...existing,
    name: args.name?.trim() || existing.name,
    role,
    branchSource: args.branchSource || existing.branchSource,
    disabled: Boolean(args.disabled),
  };
}

export function listHubUsersForAdmin(): HubUserAdminSummary[] {
  const now = new Date().toISOString();
  const rows = getHubStateDb()
    .prepare(
      `SELECT
        u.*,
        (
          SELECT COUNT(*)
          FROM hub_sessions s
          WHERE s.user_id = u.id AND s.expires_at > ? AND s.ended_at IS NULL
        ) AS active_session_count,
        (
          SELECT COUNT(*)
          FROM hub_sessions s
          WHERE s.user_id = u.id
        ) AS total_session_count,
        (
          SELECT COUNT(*)
          FROM user_card_overlays o
          WHERE o.user_id = u.id
        ) AS overlay_count,
        (
          SELECT COUNT(*)
          FROM hub_usage_events e
          WHERE e.user_id = u.id AND e.event_type = 'hub_open'
        ) AS hub_open_count,
        (
          SELECT MAX(seen_at)
          FROM (
            SELECT s.created_at AS seen_at
            FROM hub_sessions s
            WHERE s.user_id = u.id
            UNION ALL
            SELECT e.created_at AS seen_at
            FROM hub_usage_events e
            WHERE e.user_id = u.id
          )
        ) AS last_seen_at
       FROM hub_users u
       ORDER BY u.disabled ASC, u.role ASC, u.email ASC`
    )
    .all(now) as HubUserRow[];
  return rows.map(rowToAdminSummary);
}

export function getHubUserById(userId: string): HubUser | null {
  const row = getHubStateDb()
    .prepare("SELECT * FROM hub_users WHERE id = ?")
    .get(userId) as HubUserRow | undefined;
  return row ? rowToUser(row) : null;
}

export function getHubUserByEmail(email: string): HubUser | null {
  const row = getHubStateDb()
    .prepare("SELECT * FROM hub_users WHERE email = ?")
    .get(normalizeEmail(email)) as HubUserRow | undefined;
  return row ? rowToUser(row) : null;
}

function countActiveAdminsExcluding(userId?: string): number {
  const row = getHubStateDb()
    .prepare(
      `SELECT COUNT(*) AS count
       FROM hub_users
       WHERE role = 'admin'
         AND disabled = 0
         AND (? IS NULL OR id != ?)`
    )
    .get(userId || null, userId || null) as { count: number };
  return Number(row.count || 0);
}

export async function resetHubUserPassword(userId: string): Promise<{
  user: HubUser;
  temporaryPassword: string;
}> {
  const user = getHubUserById(userId);
  if (!user) {
    throw new Error("user not found");
  }

  const temporaryPassword = generateTemporaryHubPassword();
  const { hash, salt } = await hashHubPassword(temporaryPassword);
  const now = new Date().toISOString();
  getHubStateDb()
    .prepare(
      `UPDATE hub_users
       SET password_hash = ?, password_salt = ?, updated_at = ?
       WHERE id = ?`
    )
    .run(hash, salt, now, userId);

  getHubStateDb()
    .prepare(
      `UPDATE hub_sessions
       SET ended_at = COALESCE(ended_at, ?)
       WHERE user_id = ?`
    )
    .run(new Date().toISOString(), userId);
  return {
    user,
    temporaryPassword,
  };
}

/**
 * Self-service password change for a signed-in hub user. The caller must prove
 * knowledge of the current password (so it is safe to expose to members, unlike
 * the admin-only reset). The existing session is intentionally left intact so
 * the user stays signed in after changing their password.
 */
export async function changeHubUserPassword(args: {
  userId: string;
  currentPassword: string;
  newPassword: string;
}): Promise<HubUser> {
  const row = getHubStateDb()
    .prepare("SELECT * FROM hub_users WHERE id = ?")
    .get(args.userId) as HubUserRow | undefined;
  if (!row || row.disabled === 1) {
    throw new Error("user not found");
  }

  const currentOk = await verifyHubPassword(
    args.currentPassword,
    row.password_salt,
    row.password_hash
  );
  if (!currentOk) {
    throw new Error("current password is incorrect");
  }

  const newPassword = args.newPassword || "";
  if (newPassword.length < MIN_HUB_PASSWORD_LENGTH) {
    throw new Error(
      `new password must be at least ${MIN_HUB_PASSWORD_LENGTH} characters`
    );
  }
  if (newPassword === args.currentPassword) {
    throw new Error("new password must be different from the current password");
  }

  const { hash, salt } = await hashHubPassword(newPassword);
  const now = new Date().toISOString();
  getHubStateDb()
    .prepare(
      `UPDATE hub_users
       SET password_hash = ?, password_salt = ?, updated_at = ?
       WHERE id = ?`
    )
    .run(hash, salt, now, args.userId);

  return rowToUser(row);
}

export function disableHubUser(args: {
  actorUserId: string;
  targetUserId: string;
}): HubUser {
  if (args.actorUserId === args.targetUserId) {
    throw new Error("cannot disable your own account");
  }

  const target = getHubUserById(args.targetUserId);
  if (!target) {
    throw new Error("user not found");
  }

  if (target.role === "admin" && countActiveAdminsExcluding(target.id) < 1) {
    throw new Error("cannot disable the last active admin");
  }

  const now = new Date().toISOString();
  const transaction = getHubStateDb().transaction(() => {
    getHubStateDb()
      .prepare("UPDATE hub_users SET disabled = 1, updated_at = ? WHERE id = ?")
      .run(now, target.id);
    getHubStateDb()
      .prepare(
        `UPDATE hub_sessions
         SET ended_at = COALESCE(ended_at, ?)
         WHERE user_id = ?`
      )
      .run(now, target.id);
  });
  transaction();

  return { ...target, disabled: true };
}

export function purgeDisabledHubUser(args: {
  actorUserId: string;
  targetUserId: string;
}): void {
  if (args.actorUserId === args.targetUserId) {
    throw new Error("cannot purge your own account");
  }

  const target = getHubUserById(args.targetUserId);
  if (!target) {
    throw new Error("user not found");
  }
  if (!target.disabled) {
    throw new Error("disable the user before purging");
  }

  getHubStateDb()
    .prepare("DELETE FROM hub_users WHERE id = ? AND disabled = 1")
    .run(target.id);
}

export async function authenticateHubUser(
  email: string,
  password: string
): Promise<HubUser | null> {
  const row = getHubStateDb()
    .prepare("SELECT * FROM hub_users WHERE email = ?")
    .get(normalizeEmail(email)) as HubUserRow | undefined;
  if (!row || row.disabled === 1) return null;

  const ok = await verifyHubPassword(password, row.password_salt, row.password_hash);
  return ok ? rowToUser(row) : null;
}

export function createHubSession(userId: string): {
  token: string;
  expiresAt: Date;
} {
  const token = crypto.randomBytes(32).toString("base64url");
  const tokenHash = hashSessionToken(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_DAYS * 24 * 60 * 60 * 1000);

  getHubStateDb()
    .prepare(
      `INSERT INTO hub_sessions (id, user_id, token_hash, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(
      crypto.randomUUID(),
      userId,
      tokenHash,
      expiresAt.toISOString(),
      now.toISOString()
    );

  return { token, expiresAt };
}

export function destroyHubSession(token: string | null | undefined): void {
  if (!token) return;
  getHubStateDb()
    .prepare(
      `UPDATE hub_sessions
       SET ended_at = COALESCE(ended_at, ?)
       WHERE token_hash = ?`
    )
    .run(new Date().toISOString(), hashSessionToken(token));
}

export function getHubUserBySessionToken(
  token: string | null | undefined
): HubUser | null {
  if (!token) return null;
  const row = getHubStateDb()
    .prepare(
      `SELECT u.*, s.expires_at, s.ended_at
       FROM hub_sessions s
       JOIN hub_users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(hashSessionToken(token)) as HubSessionRow | undefined;

  if (!row || row.disabled === 1 || row.ended_at) return null;
  if (Date.parse(row.expires_at) <= Date.now()) {
    destroyHubSession(token);
    return null;
  }
  return rowToUser(row);
}

export function getHubSessionTokenFromRequest(request: Request): string | null {
  const cookieHeader = request.headers.get("cookie");
  if (!cookieHeader) return null;
  const match = cookieHeader
    .split(";")
    .map((entry) => entry.trim())
    .find((entry) => entry.startsWith(`${HUB_SESSION_COOKIE}=`));
  if (!match) return null;
  const value = match.slice(HUB_SESSION_COOKIE.length + 1);
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function getHubUserFromRequest(request: Request): HubUser | null {
  return getHubUserBySessionToken(getHubSessionTokenFromRequest(request));
}

export function hubSessionCookieOptions(request: Request, expiresAt?: Date) {
  // HUB_SESSION_COOKIE_SECURE overrides; otherwise follow the request
  // protocol (x-forwarded-proto aware) so the same deployment can serve
  // HTTPS behind a proxy and plain-HTTP on the static IP simultaneously.
  const override = parseSecureCookieOverride(
    process.env.HUB_SESSION_COOKIE_SECURE
  );
  return {
    httpOnly: true,
    secure: override !== null ? override : getRequestProtocol(request) === "https",
    sameSite: "lax" as const,
    path: "/",
    expires: expiresAt,
  };
}

function hashSessionToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}
