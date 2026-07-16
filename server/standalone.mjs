// 독립(운영) 서버 스텁 — 미사용. VPS/온프레미스 승격 시 사용.
// dev 는 Vite 미들웨어가 createApiRouter() 를 마운트하지만, 운영에서는 이 독립 Node 서버가
// 같은 라우터를 재사용하고 정적 dist(프론트 빌드)를 함께 서빙한다.
//
// ⚠ 네트워크 노출 전 반드시:
//   1) server/security.mjs 의 loopback/Origin 스텁을 실제 SSO 세션·RBAC·레이트리밋으로 교체(C).
//   2) getAuthProvider() 의 sso 프로바이더 실구현.
//   3) 팀 보안 검수 통과.
// 그 전에는 listen 하지 않는다(fail-safe).
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createApiRouter } from "./api.mjs";
import { startBundleServer } from "./bundleServer.mjs";

const HARDENED = process.env.STORE_HARDENED === "1"; // 팀 검수 통과 후에만 1

export function startStandalone(port = 5180, distDir = "dist") {
  if (!HARDENED) {
    console.error(
      "[standalone] 미하드닝 상태입니다. 보안 체인을 실 인증으로 교체하고 " +
        "STORE_HARDENED=1 을 설정한 뒤에만 네트워크에 노출하세요(팀 검수 C)."
    );
    return null;
  }
  const router = createApiRouter();
  const root = path.resolve(process.cwd(), distDir);
  const server = http.createServer((req, res) => {
    router(req, res, () => {
      // 정적 dist 서빙(SPA fallback → index.html).
      let pathname;
      try {
        pathname = new URL(req.url, "http://localhost").pathname;
      } catch {
        pathname = "/";
      }
      const rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
      const abs = path.resolve(root, rel);
      const file =
        abs.startsWith(root + path.sep) && fs.existsSync(abs) && fs.statSync(abs).isFile()
          ? abs
          : path.join(root, "index.html");
      fs.createReadStream(file).pipe(res);
    });
  });
  startBundleServer(5182);
  server.listen(port, () => console.log(`[standalone] :${port} (HARDENED)`));
  return server;
}
