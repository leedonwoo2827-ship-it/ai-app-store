// dev 전용 API 보안 체인(빌더 server/security.mjs 계승, 그대로).
// ⚠ "로컬 dev" 보호용 최소 검사다:
//   - authStub → loopback(127.0.0.1/::1) 출발지만 허용(LAN 무인증 도달 차단)
//   - corsStub → Origin/Host 가 localhost 계열일 때만 허용(cross-site/CSRF·DNS rebinding 차단)
//   - rateLimitStub → 아직 no-op(레이트리밋·SSO/RBAC 는 팀 영역 C).
// 프로덕션 승격 시 authStub 을 auth/provider.mjs 의 SSO/세션·RBAC 로 교체한다.
//
// 시그니처: (req, res) => boolean   // true=통과, false=차단(차단 시 여기서 res 응답)

const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

// LAN 공유 모드(opt-in): STORE_LAN=1 이면 loopback 강제를 풀고 LAN 접근을 허용한다.
// ⚠ 프로토타입 — 백엔드 인증 없음. 신뢰된 사내망·데모 전용. 실 노출은 인증(C) 후.
const LAN = process.env.STORE_LAN === "1";

function isLoopback(req) {
  return LOOPBACK.has(req.socket?.remoteAddress || "");
}

// Origin 과 Host 의 호스트가 같은지(같은 오리진). LAN 모드의 CSRF 최소 방어.
function sameOriginHost(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // 동일 오리진 GET 은 Origin 이 없을 수 있음
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

// host 부분(포트 제외)이 로컬 계열인지. Origin(전체 URL) / Host(host:port) 둘 다 처리.
function isLocalHostname(value) {
  if (!value) return false;
  let host = value;
  try {
    host = value.includes("://") ? new URL(value).hostname : value.split(":")[0];
  } catch {
    return false;
  }
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}

function deny(res, code) {
  res.statusCode = 403;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify({ error: "forbidden", reason: code }));
  return false;
}

// (1) 출발지 검사. 기본: loopback 만. LAN 모드: 모든 출발지 허용(사내망 공유).
export function authStub(req, res) {
  if (LAN) return true;
  if (!isLoopback(req)) return deny(res, "non_loopback");
  return true;
}

// (2) Origin/Host 검사. 기본: 로컬 계열만(cross-site·DNS rebinding 차단).
//     LAN 모드: 로컬 강제를 풀되 same-origin(Origin.host === Host)만 허용해 CSRF 최소 방어.
export function corsStub(req, res) {
  if (LAN) {
    if (!sameOriginHost(req)) return deny(res, "bad_origin");
    return true;
  }
  if (req.headers.origin && !isLocalHostname(req.headers.origin))
    return deny(res, "bad_origin");
  if (!isLocalHostname(req.headers.host)) return deny(res, "bad_host");
  return true;
}

export function rateLimitStub(/* req, res */) {
  // TODO(팀/C): IP·사용자별 레이트리밋. 초과면 429 응답 후 false.
  return true;
}

// same-origin 가드(LAN·프로덕션용) — localhost 강제 없이 Origin.host===Host 만 확인(CSRF 최소 방어).
// 프로덕션은 로그인(쿠키)+역할이 실제 게이트이고, 이건 cross-site 쓰기 차단용.
export function sameOriginGuard(req, res) {
  if (!sameOriginHost(req)) return deny(res, "bad_origin");
  return true;
}

// dev(로컬 전용) 체인: loopback + localhost Origin/Host.
export const securityStubs = [authStub, corsStub, rateLimitStub];
// LAN·프로덕션 체인: same-origin 만(도메인 무관). 로그인/역할이 주 게이트.
export const sameOriginStubs = [sameOriginGuard, rateLimitStub];
