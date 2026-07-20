// 인증/네트워크 가드 선택기 (빌더 exec/provider.mjs 의 교체형 패턴 계승).
// - 네트워크 체인: dev=loopback(securityStubs) / LAN·prod=same-origin(sameOriginStubs).
// - 로그인·역할은 라우터(api.mjs)에서 getCurrentUser + route.role 로 항상 강제(모드 무관).
// 후일 실 SSO/RBAC 로 교체 시 이 선택기와 getCurrentUser 만 바꾸면 된다.
import { securityStubs, sameOriginStubs } from "../security.mjs";

export function getAuthProvider() {
  const lan = process.env.STORE_LAN === "1";
  const prod = process.env.NODE_ENV === "production";
  const sessionMode = lan || prod || process.env.AUTH_PROVIDER === "session";
  return {
    mode: sessionMode ? "session" : "stub",
    chain: sessionMode ? sameOriginStubs : securityStubs,
  };
}
