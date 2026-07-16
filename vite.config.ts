import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { fileURLToPath } from "node:url";

// ESM 설정 파일이라 __dirname 이 없다 → import.meta.url 로 루트 디렉터리를 구한다.
const rootDir = path.dirname(fileURLToPath(import.meta.url));

// dev 전용 스토어 API(/api/*)를 Vite dev 서버에 마운트한다(빌더와 동일한 패턴).
// 실제 라우트·핸들러는 server/api.mjs("마운트 가능한 API 레이어")에 모여 있고,
// 여기서는 connect 미들웨어용 register 어댑터로 그걸 마운트만 한다.
// 번들 서빙 오리진(별도 포트 5182)도 함께 기동한다(마켓 미리보기 격리용).
// 프로덕션 번들엔 이 플러그인이 빠진다(apply:"serve").
const BUNDLE_PORT = 5182;

function ubionStoreApi() {
  return {
    name: "ubion-store-api",
    apply: "serve" as const,
    async configureServer(server: any) {
      // 라우터(메서드 + :param 경로 매칭)를 미들웨어로 마운트. 매칭 없으면 next().
      // @ts-ignore — 서버 전용 JS 모듈(타입 정의 없음)
      const { createApiRouter } = await import("./server/api.mjs");
      const router = createApiRouter();
      server.middlewares.use((req: any, res: any, next: any) =>
        router(req, res, next)
      );

      // 앱 번들 전용 정적 오리진(다른 포트) — 빌드형 앱의 상대경로 에셋 로드용.
      // @ts-ignore — 서버 전용 JS 모듈(타입 정의 없음)
      const { startBundleServer } = await import("./server/bundleServer.mjs");
      startBundleServer(BUNDLE_PORT);
    },
  };
}

export default defineConfig(({ command }) => {
  const isDev = command === "serve";
  return {
    plugins: [react(), ...(isDev ? [ubionStoreApi()] : [])],
    resolve: {
      alias: { "@shared": path.resolve(rootDir, "shared") },
    },
    define: isDev
      ? {
          "import.meta.env.VITE_BUNDLE_ORIGIN": JSON.stringify(
            `http://127.0.0.1:${BUNDLE_PORT}`
          ),
        }
      : {},
    build: {
      // 스토어 프론트 + 데모 소비 페이지를 함께 번들(멀티 엔트리).
      rollupOptions: {
        input: {
          main: path.resolve(rootDir, "index.html"),
          consumer: path.resolve(rootDir, "consumer/index.html"),
        },
      },
    },
    server: {
      port: 5180,
      // 기본: 127.0.0.1(loopback)에만 바인딩 → LAN 미노출.
      // STORE_LAN=1(run-lan.bat): 0.0.0.0 바인딩 → 사내망 공유(프로토타입, 인증 없음).
      host: process.env.STORE_LAN === "1" ? true : "127.0.0.1",
    },
  };
});
