// PM2 프로세스 정의 (caind-oda-saas 형식 계승). 단일 프로세스(fork) — JSON 저장 동시성 안전.
//   cd <repo> && npm ci && npm run build && pm2 start ecosystem.config.js && pm2 save && pm2 startup
//   업데이트: git pull && npm ci && npm run build && pm2 reload ai-app-store
// 실제 값(JWT_SECRET·초기 관리자)은 .env 로 주입(dotenv 미사용 → PM2 env 또는 셸 export).
module.exports = {
  apps: [
    {
      name: "ai-app-store",
      script: "server/standalone.mjs",
      instances: 1,
      exec_mode: "fork",
      autorestart: true,
      max_memory_restart: "512M",
      env: {
        NODE_ENV: "production",
        AUTH_PROVIDER: "session",
        PORT: "5180",
        // JWT_SECRET / STORE_ADMIN_ID / STORE_ADMIN_PW 는 .env 또는 여기(운영 비밀) 에 채운다.
        // 예: JWT_SECRET: "<openssl rand -hex 32 결과>",
      },
    },
  ],
};
