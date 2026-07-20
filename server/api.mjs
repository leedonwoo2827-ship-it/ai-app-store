// 마운트 가능한 API 레이어 — 라우터(메서드 + :param) + 네트워크 가드 + 로그인/역할 게이팅.
// dev: Vite 미들웨어가 createApiRouter() 마운트. 운영: standalone.mjs 가 같은 라우터 재사용.
import { getAuthProvider } from "./auth/provider.mjs";
import { getCurrentUser } from "./auth/session.mjs";
import { sendJson } from "./http.mjs";
import { handleIngestPush, handleIngestUpload } from "./ingest-endpoint.mjs";
import { handleIngestGithub } from "./github-endpoint.mjs";
import {
  handleCatalog, handleAppDetail, handleManifest, handleMcp, handleBundle,
  handleRegistryIndex, handleInstall, handleDownload, handleRequestAccess, handleMyAccess,
} from "./catalog-endpoint.mjs";
import { handleResolveCoordinate } from "./coordinate-endpoint.mjs";
import { handleQueue, handleTransition, handleDeleteVersion, handleDeleteApp, handleRequestsList, handleDecideRequest } from "./admin-endpoint.mjs";
import { handleMyApps } from "./mypage-endpoint.mjs";
import {
  handleLogin, handleLogout, handleMe,
  handleUsersList, handleUserCreate, handleUserUpdate, handleUserDelete,
} from "./auth-endpoint.mjs";

const auth = getAuthProvider();

// 역할 위계: viewer < uploader < admin. route.role 은 "최소 필요 역할".
const RANK = { viewer: 1, uploader: 2, admin: 3 };

function compile(pattern) {
  const names = [];
  const rx = pattern.replace(/:[A-Za-z0-9_]+/g, (m) => {
    names.push(m.slice(1));
    return "([^/]+)";
  });
  return { rx: new RegExp("^" + rx + "$"), names };
}

// 라우트 표. role 없으면 공개(로그인 불필요). role 있으면 최소 역할 이상만.
// 소비 계약(registry/manifest/mcp/bundle)도 로그인 뒤(같은 사이트 쿠키). 실 서비스-auth 는 C.
const ROUTES = [
  // 인증(공개 login, 나머지는 세션으로 자체 처리)
  { m: "POST", p: "/api/auth/login", h: handleLogin },
  { m: "POST", p: "/api/auth/logout", h: handleLogout },
  { m: "GET", p: "/api/auth/me", h: handleMe },

  // 그룹 A — 인입(uploader+)
  { m: "POST", p: "/api/ingest/push", h: handleIngestPush, role: "uploader" },
  { m: "POST", p: "/api/ingest/upload", h: handleIngestUpload, role: "uploader" },
  { m: "POST", p: "/api/ingest/github", h: handleIngestGithub, role: "uploader" },

  // 마이페이지(uploader+, 본인 것만)
  { m: "GET", p: "/api/mine", h: handleMyApps, role: "uploader" },

  // 그룹 B — 카탈로그/소비(viewer+)
  { m: "GET", p: "/api/catalog", h: handleCatalog, role: "viewer" },
  { m: "GET", p: "/api/registry/index.json", h: handleRegistryIndex, role: "viewer" },
  { m: "GET", p: "/api/apps/:appId/manifest", h: handleManifest, role: "viewer" },
  { m: "GET", p: "/api/apps/:appId/mcp", h: handleMcp, role: "viewer" },
  { m: "GET", p: "/api/apps/:appId/bundle", h: handleBundle, role: "viewer" },
  { m: "GET", p: "/api/apps/:appId/download", h: handleDownload, role: "viewer" },
  // 좌표 해석 → 권한 확인 → 단기 다운로드 토큰(AI Works 하네스가 호출)
  { m: "GET", p: "/api/coordinates/:coordinateId/resolve", h: handleResolveCoordinate, role: "viewer" },
  { m: "POST", p: "/api/apps/:appId/install", h: handleInstall, role: "viewer" },
  // 앱 신청(사용자별 사용 요청) + 내 접근 상태
  { m: "POST", p: "/api/apps/:appId/request", h: handleRequestAccess, role: "viewer" },
  { m: "GET", p: "/api/apps/:appId/access", h: handleMyAccess, role: "viewer" },
  { m: "GET", p: "/api/apps/:appId", h: handleAppDetail, role: "viewer" },

  // 그룹 C — 관리자(admin)
  { m: "GET", p: "/api/admin/queue", h: handleQueue, role: "admin" },
  // 앱 신청 승인
  { m: "GET", p: "/api/admin/requests", h: handleRequestsList, role: "admin" },
  { m: "POST", p: "/api/admin/requests/:appId/:uid", h: handleDecideRequest, role: "admin" },
  { m: "POST", p: "/api/admin/apps/:appId/versions/:version/transition", h: handleTransition, role: "admin" },
  { m: "DELETE", p: "/api/admin/apps/:appId/versions/:version", h: handleDeleteVersion, role: "admin" },
  { m: "DELETE", p: "/api/admin/apps/:appId", h: handleDeleteApp, role: "admin" },
  // 사용자 관리(admin)
  { m: "GET", p: "/api/admin/users", h: handleUsersList, role: "admin" },
  { m: "POST", p: "/api/admin/users", h: handleUserCreate, role: "admin" },
  { m: "PATCH", p: "/api/admin/users/:id", h: handleUserUpdate, role: "admin" },
  { m: "DELETE", p: "/api/admin/users/:id", h: handleUserDelete, role: "admin" },
].map((r) => ({ ...r, ...compile(r.p) }));

function passSecurity(req, res) {
  for (const stub of auth.chain) {
    if (stub(req, res) !== true) return false;
  }
  return true;
}

export function createApiRouter() {
  return function router(req, res, next) {
    let pathname;
    try {
      pathname = new URL(req.url, "http://localhost").pathname;
    } catch {
      return next ? next() : undefined;
    }
    if (!pathname.startsWith("/api/")) return next ? next() : undefined;

    for (const route of ROUTES) {
      if (route.m !== req.method) continue;
      const match = route.rx.exec(pathname);
      if (!match) continue;
      if (!passSecurity(req, res)) return; // 차단 시 stub 이 응답

      // 로그인 사용자 주입(항상). 역할 게이팅.
      req.user = getCurrentUser(req);
      if (route.role) {
        if (!req.user) return sendJson(res, 401, { error: "unauthenticated" });
        if ((RANK[req.user.role] || 0) < RANK[route.role])
          return sendJson(res, 403, { error: "forbidden", need: route.role });
      }

      const params = {};
      route.names.forEach((n, i) => (params[n] = decodeURIComponent(match[i + 1])));
      try {
        return Promise.resolve(route.h(req, res, params)).catch((e) => {
          console.error("[api] handler error:", e);
          if (!res.headersSent) sendJson(res, 500, { error: "server_error" });
        });
      } catch (e) {
        console.error("[api] handler threw:", e);
        if (!res.headersSent) sendJson(res, 500, { error: "server_error" });
        return;
      }
    }
    return sendJson(res, 404, { error: "no_route", path: pathname });
  };
}

export const HTTP_ROUTES = ROUTES;
