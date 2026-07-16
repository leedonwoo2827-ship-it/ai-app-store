// 마운트 가능한 API 레이어 — 라우터(메서드 + :param 경로 매칭) + 보안 체인.
// dev: Vite 미들웨어가 createApiRouter() 를 마운트. 운영: standalone.mjs 가 같은 라우터를 재사용.
// 빌더 server/api.mjs 의 "마운트 가능한 레이어 + withSecurity" 정신을 계승하되,
// :param 경로 때문에 connect prefix 매칭 대신 자체 라우터를 둔다.
import { securityStubs } from "./security.mjs";
import { getAuthProvider } from "./auth/provider.mjs";
import { sendJson } from "./http.mjs";
import { handleIngestPush, handleIngestUpload } from "./ingest-endpoint.mjs";
import {
  handleCatalog,
  handleAppDetail,
  handleManifest,
  handleMcp,
  handleBundle,
  handleRegistryIndex,
  handleInstall,
} from "./catalog-endpoint.mjs";
import {
  handleQueue,
  handleTransition,
  handleDeleteVersion,
  handleDeleteApp,
} from "./admin-endpoint.mjs";

// 시작 시 인증 프로바이더 확정(fail-closed) — 알 수 없는 AUTH_PROVIDER 면 여기서 throw.
const auth = getAuthProvider();

// "/api/apps/:appId/manifest" → 정규식 + 파라미터 이름.
function compile(pattern) {
  const names = [];
  const rx = pattern.replace(/:[A-Za-z0-9_]+/g, (m) => {
    names.push(m.slice(1));
    return "([^/]+)";
  });
  return { rx: new RegExp("^" + rx + "$"), names };
}

// 라우트 표. 위에서부터 첫 매칭. 구체 경로를 먼저(예: /manifest 를 /:appId 보다 먼저).
const ROUTES = [
  // 그룹 A — 인입
  { m: "POST", p: "/api/ingest/push", h: handleIngestPush },
  { m: "POST", p: "/api/ingest/upload", h: handleIngestUpload },
  // 그룹 B — 카탈로그/소비
  { m: "GET", p: "/api/catalog", h: handleCatalog },
  { m: "GET", p: "/api/registry/index.json", h: handleRegistryIndex },
  { m: "GET", p: "/api/apps/:appId/manifest", h: handleManifest },
  { m: "GET", p: "/api/apps/:appId/mcp", h: handleMcp },
  { m: "GET", p: "/api/apps/:appId/bundle", h: handleBundle },
  { m: "POST", p: "/api/apps/:appId/install", h: handleInstall },
  { m: "GET", p: "/api/apps/:appId", h: handleAppDetail },
  // 그룹 C — 관리자
  { m: "GET", p: "/api/admin/queue", h: handleQueue },
  {
    m: "POST",
    p: "/api/admin/apps/:appId/versions/:version/transition",
    h: handleTransition,
  },
  {
    m: "DELETE",
    p: "/api/admin/apps/:appId/versions/:version",
    h: handleDeleteVersion,
  },
  { m: "DELETE", p: "/api/admin/apps/:appId", h: handleDeleteApp },
].map((r) => ({ ...r, ...compile(r.p) }));

// 보안 체인(현재 loopback+Origin 스텁). 하나라도 false 면 차단.
function passSecurity(req, res) {
  for (const stub of auth.chain || securityStubs) {
    if (stub(req, res) !== true) return false;
  }
  return true;
}

// 라우터: (req,res,next) 미들웨어. /api/* 만 처리, 그 외는 next().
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
      if (!passSecurity(req, res)) return; // 차단 시 stub 이 이미 응답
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
    // /api/ 인데 매칭 없음 → 404(next 로 흘리지 않음).
    return sendJson(res, 404, { error: "no_route", path: pathname });
  };
}

// 운영/독립 서버용 별칭(standalone.mjs 가 사용).
export const HTTP_ROUTES = ROUTES;
