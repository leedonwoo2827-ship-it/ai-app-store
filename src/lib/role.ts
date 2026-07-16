// 역할 상태(dev 스위처). 실제 로그인·매핑은 C(SSO/RBAC)에서 대체된다.
// localStorage 에 현재 역할을 저장하고, useSyncExternalStore 로 반응형 구독.
import { useSyncExternalStore } from "react";
import type { Role } from "@shared/contracts";

const KEY = "ubion.store.role";
const listeners = new Set<() => void>();

function read(): Role {
  const v = (localStorage.getItem(KEY) || "viewer") as Role;
  return v === "admin" || v === "uploader" ? v : "viewer";
}
let current: Role = typeof localStorage !== "undefined" ? read() : "viewer";

export function setRole(r: Role) {
  current = r;
  try {
    localStorage.setItem(KEY, r);
  } catch {
    /* 무시 */
  }
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useRole(): Role {
  return useSyncExternalStore(subscribe, () => current, () => current);
}

// 권한 헬퍼(프론트 게이팅 — 실집행은 C).
export const can = {
  upload: (r: Role) => r === "uploader" || r === "admin",
  admin: (r: Role) => r === "admin",
};
