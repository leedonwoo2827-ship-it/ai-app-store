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

// 앱 번들 형태: 단일 HTML vs 빌드형(멀티파일 + dist).
export type BundleKind = "single-html" | "build";

// 인입 출처.
export type IngestSource = "push" | "upload" | "github";

// 로그인 사용자(공개 형태 — passwordHash 제외). 저장은 data/users.json.
export interface User {
  id: string; // username(로그인 아이디), PK
  name: string;
  role: Role;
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
  entry: string; // "index.html" | "dist/index.html"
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
}
export interface RegistryIndex {
  schema: "ubion-app-registry/v0";
  generatedAt: number;
  apps: RegistryEntry[];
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
