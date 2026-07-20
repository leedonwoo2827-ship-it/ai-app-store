# DATA MODEL — AI App Store

런타임 상태는 전부 **`data/`** 폴더(gitignore). 단일 PM2 프로세스 + 동기 read-modify-write +
원자적 rename 으로 동시 접근에 안전. 후일 SQLite/Postgres 로 **드롭인 교체**(인터페이스 유지).

```
data/
├─ users.json      # 로그인 계정          (UserStore, server/auth/users.mjs)
├─ registry.json   # 앱·버전·좌표 인덱스   (Registry,   server/registry.mjs)
├─ apps/<appId>/<version>/   # 번들 파일    (BundleStore, server/bundleStore.mjs)
│   └─ index.html | app.yaml | app.mcp.json | SKILL.md? | dist/… | download.zip(local)
└─ registry.db     # (후일) SQLite 교체 자리
```

## 엔티티 (현재 JSON → 후일 SQL 테이블 1:1)

### users  (PK: `id`)
| 필드 | 타입 | 설명 |
|---|---|---|
| id | string | 로그인 아이디(username) |
| name | string | 표시 이름 |
| role | 'admin' \| 'uploader' \| 'viewer' | 권한 |
| division | string? | 소속 부서 — 좌표 권한 판정(access∩division). ⚠ 후일 OIDC 클레임→division 매핑으로 대체 |
| passwordHash | string | bcrypt 해시(공개 API 응답엔 제외) |
| createdAt / updatedAt | number(ms) | |

시드: `admin`(admin, 플랫폼) + `guest1`~`guest10`(uploader, 부서 순환 배정), 비번 `1234`(bcrypt). 초기 관리자는 `STORE_ADMIN_ID/PW` env override.

### apps  (PK: `appId`)  — `shared/contracts.ts` StoreApp
appId · name · creator(=업로더 아이디) · division · access('department'|'company') ·
category? · desc · tags[] · installs · currentVersion(게시된 버전 포인터) · createdAt · updatedAt

### versions  (PK: `(appId, version)`)  — AppVersion
appId · version · status('draft'|'review'|'approved'|'published'|'rejected') · kind('single-html'|'build'|'local') ·
manifest(app.yaml 파싱) · mcp(app.mcp.json) · hasSkill · hasDownload?(local ZIP) · entry · size · fileCount · checksum(sha256) ·
source('push'|'upload'|'github') · sourceUrl?(github) · reason?(반려) · submittedAt · updatedAt

### coordinates  (PK: `coordinateId`)  — Coordinate  ★ 앱스토어→AI Works 배포 좌표(openship Link+ApiKey 차용)
coordinateId(uuid) · appId · version · channel('ai-works') · access · division · fileRef{type:'hosted'|'external', url?} ·
checksum · status('active'|'revoked') · issuedAt · issuedBy(승인 관리자) · expiresAt? · lastUsedAt?
- **local 앱 게시 시** 생성. 게시 내림/반려/삭제 시 `revoked`.
- 해석: `GET /api/coordinates/:id/resolve` → `canAccess`(access∩division) 통과 시 **단기 서명 다운로드 토큰** 발급 → 토큰으로 `download.zip` 다운로드.

## 관계 (ER)
```
users (1) ──< apps (creator)          # 한 사용자가 올린 앱들 → 마이페이지
apps  (1) ──< versions (appId)        # 앱의 버전 이력
apps.currentVersion ──> versions      # 현재 게시 버전
versions (1) ──< coordinates          # local 게시 버전의 배포 좌표(활성 1개)
users.division ∩ coordinates.access/division   # 다운로드 권한 판정
```

## 라이프사이클 (상태 전이 — registry.mjs TRANSITIONS)
```
draft → review → approved → published
             ↘ rejected
approved → review (승인취소) ,  published → approved (게시내림)
```
게시 버전만 카탈로그·레지스트리에 노출. `→published` 시 currentVersion 갱신 + (local) 좌표 mint. 게시 이탈 시 좌표 revoke.

## 인터페이스 경계 (교체 지점)
- **UserStore** (`server/auth/users.mjs`): verify/getUser/list/create/update/delete/seed
- **Registry** (`server/registry.mjs`): getApp/listApps/upsertVersion/transition/install/remove*/buildCatalog/buildRegistryIndex/queue/listByCreator + 좌표(mintCoordinate/revokeCoordinates/getCoordinate/listCoordinates/touchCoordinate)
- **Access** (`server/auth/access.mjs`): canAccess(user, {access,division}) — 좌표/다운로드 권한 게이트(후일 OIDC 시임 대체)
- **BundleStore** (`server/bundleStore.mjs`): writeBundle/readBundleText/listBundle/deleteVersion…

JSON → SQLite 마이그레이션 순서(후일):
1. 위 3 인터페이스 뒤 구현만 `better-sqlite3` 로 교체(같은 시그니처).
2. 테이블: users, apps, versions(+ `versions.status`, `apps.division` 인덱스). 번들 파일은 그대로 디스크(`apps/`) 유지 또는 BLOB.
3. 1회 마이그레이션 스크립트로 기존 `*.json` → 테이블 적재. 앱/소비/인증 흐름은 불변.
