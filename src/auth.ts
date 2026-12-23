import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { getAuthUserByEmail } from "@/server/services/users";
import { checkRateLimit, resetRateLimit } from "@/lib/rate-limit";

const devSecret = "cold-erp-local-development-secret-change-me-in-production-9f2c7a1e";

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  secret: process.env.AUTH_SECRET || devSecret,
  session: { strategy: "jwt", maxAge: 60 * 60 * 12 },
  pages: { signIn: "/login" },
  providers: [
    Credentials({
      name: "Email and password",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        const email = String(credentials?.email ?? "").trim().toLowerCase();
        const password = String(credentials?.password ?? "");
        if (!email || !password) return null;

        const key = `login:${email}`;
        if (!checkRateLimit(key, 8, 10 * 60 * 1000)) {
          throw new Error("Too many sign-in attempts. Wait 10 minutes and try again.");
        }

        const db = await getDb();
        const record = await getAuthUserByEmail(db, email);
        if (!record || !record.isActive) {
          // Run a dummy compare so response time does not reveal whether the email exists.
          await bcrypt.compare(password, "$2a$10$7EqJtq98hPqEX7fNZaFWoO5fM4Yq2V5fJkq5Yh0m2Q3xJ8R1o6Q8e");
          return null;
        }
        const valid = await bcrypt.compare(password, record.passwordHash);
        if (!valid) return null;

        resetRateLimit(key);
        await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, record.id));
        return {
          id: String(record.id),
          name: record.name,
          email: record.email,
          role: record.roleCode,
          roleName: record.roleName,
          permissions: record.permissions,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      const t = token as Record<string, unknown>;
      if (user) {
        const u = user as { id?: string; role?: string; roleName?: string; permissions?: string[] };
        t.userId = u.id;
        t.role = u.role;
        t.roleName = u.roleName;
        t.permissions = u.permissions ?? [];
      }
      return token;
    },
    async session({ session, token }) {
      const t = token as Record<string, unknown>;
      if (session.user) {
        session.user.id = String(t.userId ?? token.sub ?? "");
        session.user.role = String(t.role ?? "none");
        session.user.roleName = String(t.roleName ?? "User");
        session.user.permissions = Array.isArray(t.permissions) ? (t.permissions as string[]) : [];
      }
      return session;
    },
  },
});
