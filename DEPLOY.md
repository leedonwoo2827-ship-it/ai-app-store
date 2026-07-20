# DEPLOY — AI App Store (VPS 배포 런북)

Hostinger KVM / Ubuntu LTS + Node 20 + PM2 + Nginx + certbot.
(caind-oda-saas 와 동일 패턴. Docker 없음, 단일 프로세스.)

> ⚠ 이 앱은 프로토타입입니다. 공개 인터넷에 노출하면 **로그인 게이트가 유일한 방어선**입니다.
> 배포 전 반드시: (1) `JWT_SECRET` 교체, (2) 관리자·게스트 **비밀번호 변경**(기본 1234 금지),
> (3) HTTPS(certbot)로 `Secure` 쿠키 활성. 실 SSO/RBAC·샌드박스는 회사 구축(C) 몫.

## 0. 서버 준비 (Ubuntu, root)
```bash
apt update && apt upgrade -y
ufw allow 22 && ufw allow 80 && ufw allow 443 && ufw enable
# Node 20 (nodesource)
curl -fsSL https://deb.nodesource.com/setup_20.x | bash - && apt install -y nodejs
npm i -g pm2
apt install -y nginx git
```

## 1. 코드 배포 (git clone)
```bash
cd /opt   # 원하는 위치
git clone https://github.com/leedonwoo2827-ship-it/ai-app-store.git
cd ai-app-store
npm ci
npm run build          # tsc + vite build → dist/ (프론트+consumer)
```

## 2. 시크릿/관리자 설정
`ecosystem.config.js` 의 `env` 에 아래를 채운다(또는 셸 export):
```js
env: {
  NODE_ENV: "production",
  AUTH_PROVIDER: "session",
  PORT: "5180",
  JWT_SECRET: "<openssl rand -hex 32 결과>",
  STORE_ADMIN_ID: "admin",
  STORE_ADMIN_PW: "<강한 비밀번호>",
}
```
`JWT_SECRET` 생성: `openssl rand -hex 32`.
(참고 템플릿: `deploy/.env.production.sample`)

## 3. 계정·데이터 초기화
```bash
# 최초 기동 시 data/users.json 이 자동 시드된다(admin + guest1~10, 비번 1234).
# 초기 관리자만 env 로 바꾸려면 STORE_ADMIN_ID/PW 설정 후:
npm run seed:users      # (선택) 계정 강제 재시드
# 더미 앱은 없음(배포본은 빈 카탈로그). 로컬 데모 앱이 섞였다면:
npm run reset           # 앱 데이터만 초기화(계정 유지)
```

## 4. 프로세스 기동 (PM2)
```bash
pm2 start ecosystem.config.js
pm2 save
pm2 startup             # 출력되는 명령 1줄 복사 실행(부팅 자동시작)
pm2 logs ai-app-store   # 확인
```
standalone 은 `127.0.0.1:5180` 에 바인딩된다(외부 직접 노출 X — Nginx 뒤).

## 5. Nginx 리버스 프록시
```bash
cp deploy/nginx.conf.sample /etc/nginx/sites-available/ai-app-store
# server_name 을 실제 도메인(또는 VPS IP)으로 수정
ln -s /etc/nginx/sites-available/ai-app-store /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx
```

## 6. HTTPS (certbot) — 도메인 있을 때
```bash
apt install -y certbot python3-certbot-nginx
certbot --nginx -d your-domain.com     # 443 + HTTP→HTTPS 리다이렉트 자동
```
도메인이 없으면 `http://<VPS-IP>/` 로 접속(단, 쿠키 Secure 미적용 → HTTP 는 임시 데모만).

## 7. 접속·확인
- `https://<도메인>/` → 로그인 화면. `admin / <설정한 비번>` 로 로그인.
- guest1~10 으로 업로드 → 마이페이지 → admin 승인·게시 → 카탈로그 → `/consumer/` 실행.

## 업데이트 (재배포)
```bash
cd /opt/ai-app-store
git pull
npm ci && npm run build
pm2 reload ai-app-store
```
`data/`(계정·앱·번들)와 `.env`/`ecosystem` 시크릿은 유지된다.

## 백업
- `data/` 폴더 전체(계정 users.json + registry.json + apps/ 번들)가 상태의 전부.
  주기적으로 `tar czf backup-$(date +%F).tgz data/` 권장.

## 방화벽/포트
- 외부 오픈: 80/443(Nginx). 5180 은 로컬 전용(외부 오픈 금지).
- GitHub 인입은 **아웃바운드 인터넷** 필요(codeload.github.com). 폐쇄망이면 프록시/미러 필요.
