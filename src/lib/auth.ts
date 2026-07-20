// 로그인 세션 상태(실 인증). caind 패턴 이식 — /api/auth/me 로 현재 사용자 확인.
// dev 역할 스위처를 대체한다. role 은 서버 세션에서 온다.
import { useSyncExternalStore } from "react";
import type { Role, User } from "@shared/contracts";
import { apiLogin, apiLogout, apiMe } from "./storeApi";

type AuthState = { user: User | null; loading: boolean };
let state: AuthState = { user: null, loading: true };
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}
function set(next: Partial<AuthState>) {
  state = { ...state, ...next };
  emit();
}

// 초기 1회 세션 확인.
let started = false;
export async function refreshAuth() {
  try {
    const user = await apiMe();
    set({ user, loading: false });
  } catch {
    set({ user: null, loading: false });
  }
}
function ensureStarted() {
  if (started) return;
  started = true;
  refreshAuth();
}

export async function login(id: string, password: string) {
  const { user } = await apiLogin(id, password);
  set({ user, loading: false });
  return user;
}
export async function logout() {
  await apiLogout();
  set({ user: null, loading: false });
}

function subscribe(l: () => void) {
  ensureStarted();
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}
export function useAuth(): AuthState {
  return useSyncExternalStore(subscribe, () => state, () => state);
}

// 권한 헬퍼(프론트 게이팅 — 서버가 실제 강제).
const RANK: Record<Role, number> = { viewer: 1, uploader: 2, admin: 3 };
export const can = {
  upload: (r?: Role) => !!r && RANK[r] >= 2,
  admin: (r?: Role) => r === "admin",
};
