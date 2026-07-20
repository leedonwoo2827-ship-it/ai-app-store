// 스토어 API 타입드 클라이언트. 프론트(카탈로그/상세/관리자/업로드)가 이 하나로만 백엔드와 통신한다.
// 상대경로 /api/* (dev 는 Vite 미들웨어, 운영은 standalone 이 같은 라우터 마운트).
import type {
  AppStatus,
  BundleKind,
  CatalogCard,
  IngestPayload,
  IngestResult,
  Manifest,
  McpDescriptor,
  RegistryIndex,
  RunInfo,
  StoreApp,
  AppVersion,
  User,
  Role,
} from "@shared/contracts";

async function j<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let detail: unknown = undefined;
    try {
      detail = await res.json();
    } catch {
      /* 무시 */
    }
    throw new ApiError(res.status, detail);
  }
  return res.json() as Promise<T>;
}

export class ApiError extends Error {
  constructor(public status: number, public detail: unknown) {
    super(`API ${status}`);
  }
}

// ── 그룹 B: 카탈로그/소비 ──
export interface CatalogQuery {
  division?: string;
  category?: string;
  q?: string;
  sort?: "installs" | "recent" | "name";
}
export async function fetchCatalog(query: CatalogQuery = {}) {
  const p = new URLSearchParams();
  if (query.division) p.set("division", query.division);
  if (query.category) p.set("category", query.category);
  if (query.q) p.set("q", query.q);
  if (query.sort) p.set("sort", query.sort);
  return j<{ items: CatalogCard[]; total: number }>(
    await fetch(`/api/catalog?${p.toString()}`)
  );
}
export async function fetchAppDetail(appId: string) {
  return j<{ app: StoreApp; versions: AppVersion[] }>(
    await fetch(`/api/apps/${encodeURIComponent(appId)}`)
  );
}
export async function fetchManifestJson(appId: string, version?: string) {
  const q = version ? `&version=${encodeURIComponent(version)}` : "";
  return j<Manifest>(
    await fetch(`/api/apps/${encodeURIComponent(appId)}/manifest?format=json${q}`)
  );
}
export async function fetchMcp(appId: string, version?: string) {
  const q = version ? `?version=${encodeURIComponent(version)}` : "";
  return j<McpDescriptor>(
    await fetch(`/api/apps/${encodeURIComponent(appId)}/mcp${q}`)
  );
}
// 번들 pull. single-html 은 html 텍스트, build 는 파일세트 JSON, local 은 실행·다운로드 정보 JSON.
export interface BundleResult {
  kind: BundleKind;
  checksum: string;
  html?: string;
  entry?: string;
  runUrl?: string;
  files?: { path: string; content: string }[];
  // local 전용
  run?: RunInfo | null;
  requires_key?: string[];
  models?: string[];
  source_url?: string | null;
  downloadUrl?: string | null;
}
export async function fetchBundle(appId: string, version?: string): Promise<BundleResult> {
  const q = version ? `?version=${encodeURIComponent(version)}` : "";
  const res = await fetch(`/api/apps/${encodeURIComponent(appId)}/bundle${q}`);
  if (!res.ok) throw new ApiError(res.status, undefined);
  const kind = (res.headers.get("x-bundle-kind") as BundleKind) || "single-html";
  const checksum = res.headers.get("x-bundle-checksum") || "";
  if (kind === "single-html") {
    return { kind, checksum, html: await res.text() };
  }
  const data = await res.json();
  if (kind === "local") {
    return {
      kind,
      checksum,
      entry: data.entry,
      run: data.run,
      requires_key: data.requires_key,
      models: data.models,
      source_url: data.source_url,
      downloadUrl: data.downloadUrl,
    };
  }
  return { kind, checksum, entry: data.entry, runUrl: data.runUrl, files: data.files };
}
export async function fetchRegistryIndex() {
  return j<RegistryIndex>(await fetch(`/api/registry/index.json`));
}
// 좌표 해석 — 권한 확인 후 단기 다운로드 토큰 + downloadUrl 수령(AI Works 하네스 흐름).
export interface ResolveResult {
  coordinateId: string;
  appId: string;
  version: string;
  checksum: string;
  token: string;
  downloadUrl: string;
  expiresInSec: number;
}
export async function resolveCoordinate(coordinateId: string) {
  return j<ResolveResult>(
    await fetch(`/api/coordinates/${encodeURIComponent(coordinateId)}/resolve`)
  );
}
export async function installApp(appId: string) {
  return j<{ installs: number }>(
    await fetch(`/api/apps/${encodeURIComponent(appId)}/install`, { method: "POST" })
  );
}

// ── 앱 신청(사용자별 사용 요청) — 신청→관리자 승인→URL 부여 ──
export type AccessStatus = "none" | "pending" | "approved" | "rejected";
export async function requestAccess(appId: string) {
  return j<{ status: AccessStatus }>(
    await fetch(`/api/apps/${encodeURIComponent(appId)}/request`, { method: "POST" })
  );
}
export async function fetchMyAccess(appId: string) {
  return j<{ status: AccessStatus }>(
    await fetch(`/api/apps/${encodeURIComponent(appId)}/access`)
  );
}
export interface AccessRequest {
  appId: string;
  uid: string;
  status: AccessStatus;
  requestedAt: number;
  decidedBy?: string;
  decidedAt?: number;
  appName: string;
}
export async function fetchRequests(status?: string) {
  const q = status ? `?status=${encodeURIComponent(status)}` : "";
  return j<{ requests: AccessRequest[] }>(await fetch(`/api/admin/requests${q}`));
}
export async function decideRequest(appId: string, uid: string, decision: "approved" | "rejected") {
  return j<{ ok: boolean; status?: AccessStatus }>(
    await fetch(`/api/admin/requests/${encodeURIComponent(appId)}/${encodeURIComponent(uid)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision }),
    })
  );
}

// ── 그룹 A: 인입 ──
export async function ingestUpload(payload: IngestPayload) {
  return j<IngestResult>(
    await fetch(`/api/ingest/upload`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    })
  );
}
export interface GithubIngest {
  url: string;
  name?: string;
  division?: string;
  access?: "department" | "company";
  desc?: string;
  tags?: string[];
  runtime?: "local"; // 로컬 실행 앱으로 등재(서버/빌드형 레포도 수용, 레포 ZIP을 다운로드로 보관)
}
export async function ingestGithub(payload: GithubIngest) {
  return j<IngestResult & { sourceUrl?: string; branch?: string }>(
    await fetch(`/api/ingest/github`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    })
  );
}

// ── 인증 ──
export async function apiLogin(id: string, password: string) {
  return j<{ user: User }>(
    await fetch(`/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, password }),
    })
  );
}
export async function apiLogout() {
  await fetch(`/api/auth/logout`, { method: "POST" });
}
export async function apiMe(): Promise<User | null> {
  const res = await fetch(`/api/auth/me`);
  if (res.status === 401) return null;
  if (!res.ok) throw new ApiError(res.status, undefined);
  const data = (await res.json()) as { user: User };
  return data.user;
}

// ── 마이페이지 ──
export interface MyAppVersion {
  version: string;
  status: AppStatus;
  kind: BundleKind;
  submittedAt: number;
  reason?: string;
}
export interface MyApp {
  appId: string;
  name: string;
  division: string;
  access: "department" | "company";
  desc: string;
  installs: number;
  currentVersion: string | null;
  updatedAt: number;
  versions: MyAppVersion[];
}
export async function fetchMine() {
  return j<{ apps: MyApp[] }>(await fetch(`/api/mine`));
}

// ── 관리자: 사용자 관리 ──
export async function fetchUsers() {
  return j<{ users: User[] }>(await fetch(`/api/admin/users`));
}
export async function createUser(u: { id: string; name?: string; role: Role; division?: string; password?: string }) {
  return j<{ user: User }>(
    await fetch(`/api/admin/users`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(u),
    })
  );
}
export async function updateUser(id: string, patch: { name?: string; role?: Role; division?: string; password?: string }) {
  return j<{ user: User }>(
    await fetch(`/api/admin/users/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    })
  );
}
export async function removeUser(id: string) {
  return j<{ ok: boolean }>(
    await fetch(`/api/admin/users/${encodeURIComponent(id)}`, { method: "DELETE" })
  );
}

// ── 그룹 C: 관리자 ──
export interface QueueRow {
  appId: string;
  version: string;
  name: string;
  creator: string;
  division: string;
  access: "department" | "company";
  status: AppStatus;
  kind: BundleKind;
  reason?: string;
  submittedAt: number;
  isCurrent: boolean;
}
export type Queue = Record<
  "review" | "approved" | "published" | "rejected" | "draft",
  QueueRow[]
>;
export async function fetchQueue() {
  return j<Queue>(await fetch(`/api/admin/queue`));
}
export async function transitionVersion(
  appId: string,
  version: string,
  to: AppStatus,
  reason?: string
) {
  return j<{ ok: boolean; from?: AppStatus; to?: AppStatus }>(
    await fetch(
      `/api/admin/apps/${encodeURIComponent(appId)}/versions/${encodeURIComponent(
        version
      )}/transition`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to, reason }),
      }
    )
  );
}
export async function deleteVersion(appId: string, version: string) {
  return j<{ ok: boolean }>(
    await fetch(
      `/api/admin/apps/${encodeURIComponent(appId)}/versions/${encodeURIComponent(version)}`,
      { method: "DELETE" }
    )
  );
}
export async function deleteApp(appId: string) {
  return j<{ ok: boolean }>(
    await fetch(`/api/admin/apps/${encodeURIComponent(appId)}`, { method: "DELETE" })
  );
}
