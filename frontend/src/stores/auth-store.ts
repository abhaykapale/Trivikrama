import { create } from "zustand";
import type { AuthStatus, SessionUser } from "@/types/auth";

interface AuthState {
  readonly status: AuthStatus;
  readonly user: SessionUser | null;
  readonly expiresAt: string | null;
  readonly sessionRevision: number;
  readonly setLoading: () => void;
  readonly setSession: (user: SessionUser, expiresAt: string | null) => void;
  readonly clearSession: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  status: "loading",
  user: null,
  expiresAt: null,
  sessionRevision: 0,
  setLoading: () => set({ status: "loading" }),
  setSession: (user, expiresAt) => set((current) => ({ status: "authenticated", user, expiresAt, sessionRevision: current.sessionRevision + (current.status !== "authenticated" || current.user?.id !== user.id || current.user?.role !== user.role ? 1 : 0) })),
  clearSession: () => set((current) => ({ status: "unauthenticated", user: null, expiresAt: null, sessionRevision: current.sessionRevision + 1 })),
}));
