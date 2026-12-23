import { eq } from "drizzle-orm";
import type { DB } from "@/db";
import { permissions, rolePermissions, roles, userRoles, users } from "@/db/schema";

export type AuthUserRecord = {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  passwordHash: string;
  isActive: boolean;
  roleCode: string;
  roleName: string;
  permissions: string[];
};

async function permissionsForUser(db: DB, userId: number, roleId: number | null): Promise<string[]> {
  if (!roleId) return [];
  const rows = await db
    .select({ code: permissions.code })
    .from(rolePermissions)
    .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
    .innerJoin(userRoles, eq(userRoles.roleId, rolePermissions.roleId))
    .where(eq(userRoles.userId, userId));
  return [...new Set(rows.map((r) => r.code))];
}

export async function getAuthUserByEmail(db: DB, email: string): Promise<AuthUserRecord | null> {
  const [row] = await db
    .select({ user: users, role: roles })
    .from(users)
    .leftJoin(userRoles, eq(userRoles.userId, users.id))
    .leftJoin(roles, eq(userRoles.roleId, roles.id))
    .where(eq(users.email, email.trim().toLowerCase()))
    .limit(1);
  if (!row) return null;
  const perms = await permissionsForUser(db, row.user.id, row.role?.id ?? null);
  return {
    id: row.user.id,
    name: row.user.name,
    email: row.user.email,
    phone: row.user.phone,
    passwordHash: row.user.passwordHash,
    isActive: row.user.isActive,
    roleCode: row.role?.code ?? "none",
    roleName: row.role?.name ?? "No role",
    permissions: perms,
  };
}

export async function getAuthUserById(db: DB, id: number): Promise<AuthUserRecord | null> {
  const [row] = await db
    .select({ user: users, role: roles })
    .from(users)
    .leftJoin(userRoles, eq(userRoles.userId, users.id))
    .leftJoin(roles, eq(userRoles.roleId, roles.id))
    .where(eq(users.id, id))
    .limit(1);
  if (!row) return null;
  const perms = await permissionsForUser(db, row.user.id, row.role?.id ?? null);
  return {
    id: row.user.id,
    name: row.user.name,
    email: row.user.email,
    phone: row.user.phone,
    passwordHash: row.user.passwordHash,
    isActive: row.user.isActive,
    roleCode: row.role?.code ?? "none",
    roleName: row.role?.name ?? "No role",
    permissions: perms,
  };
}
