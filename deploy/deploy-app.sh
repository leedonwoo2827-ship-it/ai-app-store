#!/usr/bin/env bash
# ============================================================
#  deploy-app.sh — 앱 소스(ZIP/폴더)를 스토어 경로로 자동 호스팅
#  결과 URL:  https://store.caind-expert.cloud/apps/<appId>/
#
#  배포:   ./deploy-app.sh <appId> <src>      # src = .zip 파일 또는 소스 폴더
#  해제:   ./deploy-app.sh --remove <appId>
#
#  동작: 소스 준비 → npm ci → APP_BASE 빌드 → 미사용 포트 → PM2 기동
#        → nginx snippet(경로 프록시) 생성 → reload → URL 출력
#
#  ⚠ 프로토타입: 업로드된 코드를 서버에서 실행(격리 없음). 사내 신뢰 앱만.
#  선행(1회): 스토어 nginx server 블록에 아래 한 줄 추가.
#     include /etc/nginx/snippets/app-*.conf;
#     (그리고: apt install -y unzip)
# ============================================================
set -euo pipefail

APPS_ROOT=/opt/apps
SNIPPETS=/etc/nginx/snippets
STORE_HOST="${STORE_HOST:-store.caind-expert.cloud}"

log(){ echo "[deploy] $*"; }
valid(){ [[ "$1" =~ ^[a-z0-9][a-z0-9-]*$ ]] || { echo "[deploy] bad appId: $1 (kebab-case)"; exit 1; }; }

# ── 해제 ──
if [[ "${1:-}" == "--remove" ]]; then
  APP_ID="${2:?appId 필요}"; valid "$APP_ID"
  pm2 delete "app-$APP_ID" 2>/dev/null || true; pm2 save || true
  rm -f "$SNIPPETS/app-$APP_ID.conf"
  nginx -t && systemctl reload nginx
  log "removed: app-$APP_ID"; exit 0
fi

# ── 배포 ──
APP_ID="${1:?appId 필요}"; SRC="${2:?src(zip 또는 폴더) 필요}"; valid "$APP_ID"
DEST="$APPS_ROOT/$APP_ID"
rm -rf "$DEST"; mkdir -p "$DEST"

# 소스 준비: zip 이면 풀기(최상위 단일 폴더 한 겹은 벗김 — GitHub zip 대응), 폴더면 복사
if [[ -f "$SRC" && "$SRC" == *.zip ]]; then
  command -v unzip >/dev/null || { echo "[deploy] unzip 필요: apt install -y unzip"; exit 1; }
  TMP="$(mktemp -d)"; unzip -q "$SRC" -d "$TMP"
  mapfile -t top < <(ls -A "$TMP")
  if [[ ${#top[@]} -eq 1 && -d "$TMP/${top[0]}" ]]; then cp -a "$TMP/${top[0]}/." "$DEST/"; else cp -a "$TMP/." "$DEST/"; fi
  rm -rf "$TMP"
elif [[ -d "$SRC" ]]; then
  cp -a "$SRC/." "$DEST/"
else
  echo "[deploy] src 를 찾을 수 없음: $SRC"; exit 1
fi

cd "$DEST"
[[ -f package.json ]] || { echo "[deploy] package.json 없음 — 유효한 앱 소스가 아님"; exit 1; }
log "npm ci …"; npm ci
log "build (APP_BASE=/apps/$APP_ID/) …"; APP_BASE="/apps/$APP_ID/" npm run build
[[ -f dist/server.cjs ]] || { echo "[deploy] dist/server.cjs 없음 — 빌드 실패"; exit 1; }

# 미사용 포트(5200~5999)
PORT="$(node -e 'const net=require("net");(async()=>{for(let p=5200;p<6000;p++){const ok=await new Promise(r=>{const s=net.createServer();s.once("error",()=>r(false));s.once("listening",()=>s.close(()=>r(true)));s.listen(p,"127.0.0.1");});if(ok){console.log(p);return;}}process.exit(1);})()')"
[[ -n "$PORT" ]] || { echo "[deploy] 가용 포트 없음"; exit 1; }

# .env: PORT + NODE_ENV=production 주입(키는 관리자가 별도 관리 — .env.example 플레이스홀더 유지)
#  ★ NODE_ENV=production 필수: 없으면 앱이 Vite 개발모드로 떠서 외부 Host 를 403 으로 막는다.
[[ -f .env ]] || { [[ -f .env.example ]] && cp .env.example .env || touch .env; }
if grep -q '^PORT=' .env; then sed -i "s/^PORT=.*/PORT=$PORT/" .env; else echo "PORT=$PORT" >> .env; fi
if grep -q '^NODE_ENV=' .env; then sed -i "s/^NODE_ENV=.*/NODE_ENV=production/" .env; else echo "NODE_ENV=production" >> .env; fi

log "pm2 start app-$APP_ID (port $PORT) …"
pm2 delete "app-$APP_ID" 2>/dev/null || true
NODE_ENV=production pm2 start dist/server.cjs --name "app-$APP_ID"
pm2 save

# nginx 경로 프록시 snippet (스토어 server 블록의 include 로 자동 반영)
mkdir -p "$SNIPPETS"
cat > "$SNIPPETS/app-$APP_ID.conf" <<EOF
location /apps/$APP_ID/ {
    proxy_pass http://127.0.0.1:$PORT/;
    proxy_http_version 1.1;
    proxy_set_header Host              \$host;
    proxy_set_header X-Real-IP         \$remote_addr;
    proxy_set_header X-Forwarded-For   \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
    client_max_body_size 25M;
    proxy_read_timeout 120s;
}
EOF
nginx -t && systemctl reload nginx

log "DONE"
echo "URL=https://$STORE_HOST/apps/$APP_ID/"
