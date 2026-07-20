// 독립(운영) 서버 — VPS/온프레미스 배포용. `npm run build` 후 `node server/standalone.mjs`.
// dev 는 Vite 미들웨어가 라우터를 마운트하지만, 운영에서는 이 서버가
//   (1) createApiRouter()  — 로그인·역할 게이팅 포함
//   (2) 정적 dist(프론트+consumer 빌드) SPA 서빙
//   (3) 동일 오리진 번들 서빙 `/_bundle/<appId>/<ver>/…`  (별도 포트 불필요 → Nginx 한 블록)
// 를 한 프로세스로 서빙한다. 127.0.0.1:PORT 바인딩 → Nginx 가 80/443 에서 리버스 프록시.
//
// 보안: AUTH_PROVIDER=session(또는 NODE_ENV=production) 이면 로그인·역할이 강제된다.
// JWT_SECRET(프로덕션 필수)·초기 관리자(STORE_ADMIN_ID/PW)는 .env 로 주입.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createApiRouter } from "./api.mjs";
import { APPS_ROOT } from "./bundleStore.mjs";
import { confineToRoot } from "./fileGuard.mjs";

const PORT = Number(process.env.PORT) || 5180;
const DIST = path.resolve(process.cwd(), "dist");

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".gif": "image/gif", ".webp": "image/webp", ".ico": "image/x-icon",
  ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".txt": "text/plain; charset=utf-8",
};

function serveFile(res, abs, cache = "public, max-age=3600") {
  res.statusCode = 200;
  res.setHeader("Content-Type", MIME[path.extname(abs).toLowerCase()] || "application/octet-stream");
  res.setHeader("Cache-Control", cache);
  fs.createReadStream(abs).pipe(res);
}
function seg(v) {
  const s = String(v || "").replace(/[^\w.-]+/g, "_").slice(0, 60);
  return !s || s === "." || s === ".." ? null : s;
}

// GET /_bundle/<appId>/<version>/<path…> → data/apps 하위 파일(동일 오리진 번들 서빙, SPA fallback).
function serveBundle(req, res, parts) {
  const appId = seg(parts[0]);
  const version = seg(parts[1]);
  if (!appId || !version) return notFound(res);
  const versionRoot = path.resolve(APPS_ROOT, appId, version);
  if (!versionRoot.startsWith(APPS_ROOT + path.sep)) return notFound(res);
  let rel = parts.slice(2).join("/") || "index.html";
  let abs = confineToRoot(versionRoot, rel);
  if ((!abs || !fs.existsSync(abs)) && !path.extname(rel)) {
    const spa = confineToRoot(versionRoot, "dist/index.html");
    if (spa && fs.existsSync(spa)) abs = spa;
  }
  if (!abs || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) return notFound(res);
  serveFile(res, abs, "no-store");
}

function notFound(res) {
  res.statusCode = 404;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.end("not found");
}

// 정적 dist 서빙(SPA fallback → index.html). consumer/ 는 자체 index.html 유지.
function serveStatic(req, res, pathname) {
  const rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const abs = path.resolve(DIST, rel);
  if (abs.startsWith(DIST + path.sep) && fs.existsSync(abs) && fs.statSync(abs).isFile()) {
    return serveFile(res, abs, path.extname(abs) === ".html" ? "no-store" : "public, max-age=86400");
  }
  // consumer 경로는 consumer/index.html 로.
  if (pathname.startsWith("/consumer")) {
    const c = path.join(DIST, "consumer", "index.html");
    if (fs.existsSync(c)) return serveFile(res, c, "no-store");
  }
  const index = path.join(DIST, "index.html"); // SPA fallback
  if (fs.existsSync(index)) return serveFile(res, index, "no-store");
  return notFound(res);
}

export function startStandalone() {
  if (!fs.existsSync(DIST)) {
    console.error("[standalone] dist 없음 — 먼저 `npm run build` 하세요.");
    process.exit(1);
  }
  const router = createApiRouter();
  const server = http.createServer((req, res) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    } catch {
      pathname = "/";
    }
    // 1) 동일 오리진 번들.
    if (pathname.startsWith("/_bundle/")) {
      return serveBundle(req, res, pathname.replace(/^\/_bundle\//, "").split("/").filter(Boolean));
    }
    // 2) API 라우터 → 3) 정적.
    router(req, res, () => serveStatic(req, res, pathname));
  });
  // 127.0.0.1 바인딩(Nginx 프록시). 0.0.0.0 노출은 Nginx/TLS 뒤에서만.
  const host = process.env.BIND_HOST || "127.0.0.1";
  server.listen(PORT, host, () =>
    console.log(`[standalone] http://${host}:${PORT} (NODE_ENV=${process.env.NODE_ENV}, auth=${process.env.AUTH_PROVIDER || "stub"})`)
  );
  return server;
}

startStandalone();
