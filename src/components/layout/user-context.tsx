"use client";

import * as React from "react";

export type SessionUser = {
  id: number;
  name: string;
  email: string;
  role: string;
  roleName: string;
  permissions: string[];
};

const Ctx = React.createContext<SessionUser | null>(null);

export function UserProvider({ user, children }: { user: SessionUser; children: React.ReactNode }) {
  return <Ctx.Provider value={user}>{children}</Ctx.Provider>;
}

export function useCurrentUser(): SessionUser {
  const ctx = React.useContext(Ctx);
  if (!ctx) throw new Error("useCurrentUser must be used inside UserProvider");
  return ctx;
}

export function useCan() {
  const user = React.useContext(Ctx);
  return React.useCallback((code: string) => Boolean(user?.permissions.includes(code)), [user]);
}
