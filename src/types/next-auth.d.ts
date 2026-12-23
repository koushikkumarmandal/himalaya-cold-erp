import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      role: string;
      roleName: string;
      permissions: string[];
    } & DefaultSession["user"];
  }
  interface User {
    id?: string;
    name?: string | null;
    email?: string | null;
    role?: string;
    roleName?: string;
    permissions?: string[];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    userId?: string;
    role?: string;
    roleName?: string;
    permissions?: string[];
  }
}
