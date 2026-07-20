// 세션 = JWT-in-HttpOnly-cookie (caind-oda-saas 패턴 계승).
// 서버 측 세션 스토어 없음 — JWT 자체가 세션. role 은 토큰에 넣지 않고 매 요청 user 스토어에서
// 재조회(즉시 권한 반영). 쿠키명 store_token, 7일.
import jwt from "jsonwebtoken";
import { getUser } from "./users.mjs";

const COOKIE = "store_token";
const MAX_AGE = 7 * 24 * 60 * 60; // 7d(초)
const isProd = process.env.NODE_ENV === "production";
// Secure 쿠키는 HTTPS 에서만 유효. IP+HTTP 데모에서는 꺼야 로그인 쿠키가 전송된다.
// HTTPS(도메인+certbot) 붙이면 COOKIE_SECURE=1 로 켠다.
const cookieSecure = process.env.COOKIE_SECURE === "1";

// JWT_SECRET: 프로덕션 필수(미설정 시 起動 실패). dev 는 불안전 폴백.
function secret() {
  const s = process.env.JWT_SECRET;
  if (s) return s;
  if (isProd) throw new Error("[auth] JWT_SECRET 환경변수가 필요합니다(프로덕션).");
  return "dev-insecure-secret-do-not-use-in-prod";
}

export function signToken(user) {
  return jwt.sign({ uid: user.id }, secret(), { expiresIn: "7d" });
}

// ── 단기 다운로드 토큰(좌표 해석 시 발급) ─────────────────
// 좌표+사용자+버전을 담은 짧은 만료 JWT. handleDownload 가 검증 후 원파일 서빙.
// openship ApiKey(만료·scope) 의 경량 차용 — 여기선 stateless 서명 토큰.
const DOWNLOAD_TTL = "5m";
export function signDownloadToken({ coordinateId, appId, version, uid }) {
  return jwt.sign({ t: "dl", coordinateId, appId, version, uid }, secret(), { expiresIn: DOWNLOAD_TTL });
}
// 반환 payload({coordinateId,appId,version,uid}) 또는 null(만료·위조).
export function verifyDownloadToken(token) {
  try {
    const p = jwt.verify(String(token || ""), secret());
    if (p?.t !== "dl") return null;
    return p;
  } catch {
    return null;
  }
}

export function setAuthCookie(token) {
  const flags = [`${COOKIE}=${token}`, "HttpOnly", "Path=/", `Max-Age=${MAX_AGE}`, "SameSite=Lax"];
  if (cookieSecure) flags.push("Secure"); // HTTPS 전용(VPS)
  return flags.join("; ");
}
export function clearAuthCookie() {
  const flags = [`${COOKIE}=`, "HttpOnly", "Path=/", "Max-Age=0", "SameSite=Lax"];
  if (cookieSecure) flags.push("Secure");
  return flags.join("; ");
}

function readCookie(req, name) {
  const raw = req.headers.cookie || "";
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

// 요청 → 현재 사용자(공개 형태) 또는 null. 쿠키→JWT 검증→user 재조회.
export function getCurrentUser(req) {
  const token = readCookie(req, COOKIE);
  if (!token) return null;
  let payload;
  try {
    payload = jwt.verify(token, secret());
  } catch {
    return null;
  }
  if (!payload?.uid) return null;
  return getUser(payload.uid); // role 최신값 재조회
}
