// 스토어 API 타입드 클라이언트. 프론트(카탈로그/상세/관리자/업로드)가 이 하나로만 백엔드와 통신한다.
// 상대경로 /api/* (dev 는 Vite 미들웨어, 운영은 standalone 이 같은 라우터 마운트).
import type {
  AppStatus,
  CatalogCard,
  IngestPayload,
  IngestResult,
  Manifest,
  McpDescriptor,
  RegistryIndex,
  StoreApp,
  AppVersion,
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
// 번들 pull. single-html 은 html 텍스트, build 는 파일세트 JSON.
export interface BundleResult {
  kind: "single-html" | "build";
  checksum: string;
  html?: string;
  entry?: string;
  runUrl?: string;
  files?: { path: string; content: string }[];
}
export async function fetchBundle(appId: string, version?: string): Promise<BundleResult> {
  const q = version ? `?version=${encodeURIComponent(version)}` : "";
  const res = await fetch(`/api/apps/${encodeURIComponent(appId)}/bundle${q}`);
  if (!res.ok) throw new ApiError(res.status, undefined);
  const kind = (res.headers.get("x-bundle-kind") as BundleResult["kind"]) || "single-html";
  const checksum = res.headers.get("x-bundle-checksum") || "";
  if (kind === "single-html") {
    return { kind, checksum, html: await res.text() };
  }
  const data = await res.json();
  return { kind, checksum, entry: data.entry, runUrl: data.runUrl, files: data.files };
}
export async function fetchRegistryIndex() {
  return j<RegistryIndex>(await fetch(`/api/registry/index.json`));
}
export async function installApp(appId: string) {
  return j<{ installs: number }>(
    await fetch(`/api/apps/${encodeURIComponent(appId)}/install`, { method: "POST" })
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

// ── 그룹 C: 관리자 ──
export interface QueueRow {
  appId: string;
  version: string;
  name: string;
  creator: string;
  division: string;
  access: "department" | "company";
  status: AppStatus;
  kind: "single-html" | "build";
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
