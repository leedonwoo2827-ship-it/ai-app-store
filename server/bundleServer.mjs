// 앱 번들 전용 정적 서버(dev 전용, 빌더 server/previewServer.mjs 계승).
// 스토어 프론트(5180)와 "다른 오리진"으로 번들을 서빙한다 → 빌드형 앱의 상대경로
// 에셋이 정상 로드되고, 미리보기 iframe 은 부모와 cross-origin 이라 격리가 유지된다.
//
//   GET /<appId>/<version>/<path...>   → .store-data/apps/<appId>/<version>/<path>
//   빌드형 SPA fallback: 확장자 없는 경로는 dist/index.html 로.
//
// loopback(127.0.0.1)에만 바인딩. 서빙 범위는 .store-data/apps/<appId>/<version> 하위로 제한.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { APPS_ROOT } from "./bundleStore.mjs";
import { confineToRoot } from "./fileGuard.mjs";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
};

const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
// LAN 공유 모드(opt-in) — 바인딩과 출발지 검사를 LAN 으로 완화.
const LAN = process.env.STORE_LAN === "1";

let server = null;

function seg(v) {
  const s = String(v || "").replace(/[^\w.-]+/g, "_").slice(0, 60);
  return !s || s === "." || s === ".." ? null : s;
}

function serveFile(res, absFile) {
  const ext = path.extname(absFile).toLowerCase();
  res.statusCode = 200;
  res.setHeader("Content-Type", MIME[ext] || "application/octet-stream");
  res.setHeader("Cache-Control", "no-store"); // dev: 갱신 즉시 반영
  fs.createReadStream(absFile).pipe(res);
}

function notFound(res) {
  res.statusCode = 404;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.end("not found");
}

export function startBundleServer(port = 5182) {
  if (server) return server;
  server = http.createServer((req, res) => {
    // 기본: loopback 출발지만. LAN 모드: 허용.
    if (!LAN && !LOOPBACK.has(req.socket?.remoteAddress || "")) {
      res.statusCode = 403;
      return res.end("forbidden");
    }
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    } catch {
      return notFound(res);
    }
    const parts = pathname.split("/").filter(Boolean);
    if (parts.length < 2) return notFound(res);
    const appId = seg(parts[0]);
    const version = seg(parts[1]);
    if (!appId || !version) return notFound(res);

    const versionRoot = path.resolve(APPS_ROOT, appId, version);
    if (!versionRoot.startsWith(APPS_ROOT + path.sep)) return notFound(res);

    let rel = parts.slice(2).join("/") || "index.html";
    let abs = confineToRoot(versionRoot, rel);

    // SPA fallback(빌드형): 없고 확장자 없으면 dist/index.html.
    if ((!abs || !fs.existsSync(abs)) && !path.extname(rel)) {
      const spa = confineToRoot(versionRoot, "dist/index.html");
      if (spa && fs.existsSync(spa)) abs = spa;
    }
    if (!abs || !fs.existsSync(abs) || !fs.statSync(abs).isFile())
      return notFound(res);
    serveFile(res, abs);
  });
  const host = LAN ? "0.0.0.0" : "127.0.0.1";
  server.listen(port, host, () => {
    console.log(
      `[bundleServer] 번들 오리진 :${port} (${LAN ? "LAN 공유" : "loopback 전용"})`
    );
  });
  return server;
}

// 직접 실행(npm run dev:bundle) 지원.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startBundleServer(Number(process.env.BUNDLE_PORT) || 5182);
}
