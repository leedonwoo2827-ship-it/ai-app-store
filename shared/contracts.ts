// ============================================================
// 유비온 앱스토어 — 공유 계약(타입) 단일 출처.
// 프론트(src/·consumer/)와 백엔드(server/*.mjs, JSDoc로 참조)가 같이 본다.
// 빌더의 기존 1차 자료(app.yaml 매니페스트·app.mcp.json·라이프사이클)를
// 그대로 계승하고, 실 스토어에 필요한 "버전 관리"를 추가한다.
// ============================================================

// 접근권한: department = 🔒 부서 한정, company = 🌐 전사.
export type Access = "department" | "company";

// 사용자 역할(3종). 실제 로그인·매핑은 C(SSO/RBAC)에서 getAuthProvider() 시임에 꽂힌다.
// 지금은 dev 역할 스위처로 UI 를 게이팅한다.
//   viewer   — 카탈로그 둘러보기·미리보기·설치
//   uploader — 위 + 앱 업로드·심사 요청(내 제출 관리)
//   admin    — 위 + 심사·승인·게시·삭제(관리자 콘솔)
export type Role = "viewer" | "uploader" | "admin";
export const ROLES: Role[] = ["viewer", "uploader", "admin"];
export const ROLE_LABEL: Record<Role, string> = {
  viewer: "뷰어",
  uploader: "업로더",
  admin: "관리자",
};

// 라이프사이클 상태(빌더 appStore.ts 계승).
export type AppStatus =
  | "draft"
  | "review"
  | "approved"
  | "published"
  | "rejected";

// 앱 번들 형태: 단일 HTML vs 빌드형(멀티파일 + dist) vs 로컬 실행형(사용자 PC).
//  local = 스토어가 실행하지 않고 카탈로그 등재·심사·다운로드/실행안내만 제공.
//          실행·DB·데이터는 사용자 로컬, API 키는 회사 하네스(litellm)가 배포.
export type BundleKind = "single-html" | "build" | "local";

// 로컬앱 실행 정보(runtime: local 일 때). 사용자 PC에서 setup→start 후 localhost:port.
export interface RunInfo {
  setup?: string; // 최초 준비 스크립트(예: setup.bat)
  start?: string; // 기동 스크립트(예: run_local.bat)
  port?: number; // 접속 포트(예: 3000)
}

// 인입 출처.
export type IngestSource = "push" | "upload" | "github";

// 로그인 사용자(공개 형태 — passwordHash 제외). 저장은 data/users.json.
export interface User {
  id: string; // username(로그인 아이디), PK
  name: string;
  role: Role;
  division?: string; // 소속 부서 — 좌표(Coordinate) 권한 판정에 사용.
  // ⚠ 래피드 프로토타입: 지금은 로컬 속성. 후일 AI Works OIDC 클레임→division 매핑으로 대체.
  createdAt: number;
  updatedAt: number;
}

// ── 앱 매니페스트(app.yaml) — 빌더 manifest.ts 와 동일 스키마 ──
export interface Manifest {
  app_id: string; // english kebab-case
  name: string;
  creator: string;
  division: string;
  access: Access;
  category?: string; // LobeHub식 선택 카테고리(부서와 별개 facet)
  rag_scope: string[]; // 접근 허용 데이터 범위(RAG)
  mcp_allow: string[]; // 사용 허용 도구(MCP)
  status?: AppStatus; // 선언 기본값(실제 상태는 스토어가 관리)
  // ── 로컬 실행 앱(runtime: local) / 서버 호스팅(runtime: hosted) 확장 필드 ──
  //  local  = 사용자 PC 다운로드·실행(다운로드 좌표). hosted = 스토어 서버가 호스팅(URL 발급).
  runtime?: "local" | "hosted";
  run?: RunInfo; // 로컬 실행 방법(setup/start/port)
  requires_key?: string[]; // 하네스가 배포할 회사 키 종류(예: ["litellm"])
  models?: string[]; // 사용 모델(예: ["gpt-4o"]) — 하네스 권한/라우팅 참고
  source_url?: string; // 외부 소스(GitHub/HF). 스토어 ZIP 다운로드면 생략 가능
}

// ── MCP descriptor(app.mcp.json) — 빌더 mcp.ts 와 동일 스키마 ──
export interface McpToolDecl {
  name: string;
  status: "declared" | string;
}
export interface McpDescriptor {
  $schema: string; // "ubion-app-mcp/prototype-v0"
  name: string;
  version: string;
  status: string; // "declared"
  access: Access;
  division: string;
  tools: McpToolDecl[];
  data_scopes: string[];
  note?: string;
}

// ── 스토어 인덱스: 앱(정체성·집계) ──────────────────────────
export interface StoreApp {
  appId: string; // = manifest.app_id (PK)
  name: string;
  creator: string;
  division: string;
  access: Access;
  category?: string;
  desc: string;
  tags: string[];
  installs: number; // 전역 설치 카운터(빌더 users 계승)
  currentVersion: string | null; // 현재 게시(published)된 버전 id
  createdAt: number;
  updatedAt: number;
}

// ── 스토어 인덱스: 버전(스냅샷·라이프사이클) ────────────────
export interface AppVersion {
  appId: string;
  version: string; // mcp.version 또는 자동 v1,v2…
  status: AppStatus; // 라이프사이클 상태(버전 단위)
  kind: BundleKind;
  manifest: Manifest;
  mcp: McpDescriptor;
  hasSkill: boolean; // SKILL.md 존재(노하우)
  hasDownload?: boolean; // local: 다운로드 ZIP(download.zip) 블롭 존재
  entry: string; // "index.html" | "dist/index.html" | local: run.start | ""
  size: number; // 번들 총 바이트
  fileCount: number;
  checksum: string; // "sha256:…" 번들 무결성
  source: IngestSource;
  sourceUrl?: string; // github 인입 시 원본 repo URL
  reason?: string; // 반려 사유
  submittedAt: number;
  updatedAt: number;
}

// ── 카탈로그 카드(그룹 B: /api/catalog) ─────────────────────
export interface CatalogCard {
  appId: string;
  name: string;
  creator: string;
  division: string;
  access: Access;
  category?: string;
  desc: string;
  tags: string[];
  installs: number;
  version: string; // 현재 게시 버전
  kind: BundleKind;
  runtime?: "local" | "hosted"; // local/hosted 앱 배지용
  hasSkill: boolean;
}

// ── 레지스트리 인덱스(그룹 B: /api/registry/index.json) ─────
//    ★ 스토어 ↔ AI Works 소비 계약의 심장. AI Works 가 폴링한다.
export interface RegistryEntry {
  appId: string;
  name: string;
  version: string;
  kind: BundleKind;
  access: Access;
  division: string;
  creator: string;
  mcp_allow: string[]; // 선언된 도구(교집합 강제는 C)
  rag_scope: string[]; // 선언된 데이터 범위(교집합 강제는 C)
  entry: string;
  checksum: string;
  manifestUrl: string;
  mcpUrl: string;
  bundleUrl: string;
  installs: number;
  // ── local/hosted 앱 전용(kind === "local") ──
  runtime?: "local" | "hosted";
  run?: RunInfo | null;
  requires_key?: string[];
  models?: string[];
  source_url?: string | null;
  downloadUrl?: string | null; // 스토어가 호스팅하는 다운로드 ZIP(없으면 source_url 사용)
  // ── 좌표(Coordinate): 승인 시 생성되는 AI Works 배포 좌표 ──
  coordinateId?: string | null;
  resolveUrl?: string | null; // 좌표 해석(권한 확인→단기 다운로드 토큰) 엔드포인트
}
export interface RegistryIndex {
  schema: "ubion-app-registry/v0";
  generatedAt: number;
  apps: RegistryEntry[];
}

// ── 좌표(Coordinate) — 앱스토어→AI Works 배포 좌표. openship Link+ApiKey 차용 ──
//   관리자 승인(게시) 시 생성. 원파일(ZIP)로 가는 인증된 로케이터.
//   실제 다운로드는 resolve 로 발급되는 단기 서명 토큰으로 수행(레코드 자체는 파일을 담지 않음).
export interface CoordinateFileRef {
  type: "hosted" | "external"; // hosted=스토어 download.zip / external=관리서버 URL(후일)
  url?: string; // external 일 때 관리서버 URL(이번 범위 예약)
}
export interface Coordinate {
  coordinateId: string; // 좌표 핸들(opaque, PK)
  appId: string;
  version: string;
  channel: string; // 도착 채널(현재 "ai-works")
  access: Access; // 앱 접근권한(권한 판정)
  division: string; // 앱 소속 부서(권한 판정)
  fileRef: CoordinateFileRef;
  checksum: string; // 원파일 무결성(sha256:…)
  status: "active" | "revoked";
  issuedAt: number;
  issuedBy: string; // 승인한 관리자 id
  expiresAt?: number; // 선택(좌표 자체 만료). 다운로드 토큰은 별도 단기 만료.
  lastUsedAt?: number; // 마지막 다운로드 시각(openship ApiKey)
}

// ── 인입 페이로드(그룹 A: /api/ingest/*) ────────────────────
// html · files[] · zipBase64 중 하나로 번들을 실는다(멀티파트 미사용, JSON 바디).
export interface IngestFile {
  path: string;
  content: string;
}
export interface IngestPayload {
  appId?: string; // 없으면 manifest.app_id 사용
  version?: string; // 없으면 mcp.version 또는 자동 증가
  kind?: BundleKind; // 없으면 번들 내용으로 추론
  manifest: string; // app.yaml 텍스트
  mcp?: string; // app.mcp.json 텍스트(없으면 매니페스트로 생성)
  html?: string; // 단일 HTML
  files?: IngestFile[]; // 빌드형 소스 세트
  zipBase64?: string; // 빌드형 ZIP(base64)
  downloadZipBase64?: string; // local: 사용자 PC 실행용 패키지 ZIP(불투명 블롭으로 저장)
  skill?: string; // SKILL.md 텍스트(선택)
  desc?: string; // 카탈로그 카드 설명(선택)
  tags?: string[]; // 태그(선택)
  draft?: boolean; // true 면 draft 로(기본 review)
}
export interface IngestResult {
  appId: string;
  version: string;
  status: AppStatus;
  skipped?: { path: string; reason: string }[];
}

// 부서 목록(빌더 marketplaceApps.ts 계승) — 필터 칩 기본값.
export const DIVISIONS = ["교육사업부", "경영지원", "플랫폼", "영업", "인사"];
