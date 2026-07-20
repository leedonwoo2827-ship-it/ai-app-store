// 그룹 B — 카탈로그/소비 (스토어 UI + AI Works). ★ 소비 계약의 심장.
//   GET /api/catalog                     — 카드 그리드(게시된 것만)
//   GET /api/apps/:appId                 — 상세(앱 + 버전들)
//   GET /api/apps/:appId/manifest        — app.yaml (text/yaml | ?format=json)
//   GET /api/apps/:appId/mcp             — app.mcp.json
//   GET /api/apps/:appId/bundle          — single=html / build=json 파일세트 (+checksum 헤더)
//   GET /api/registry/index.json         — AI Works 폴링용 안정 인덱스
//   POST /api/apps/:appId/install        — 설치 카운터 +1(데모)
import { sendJson, sendText, sendBuffer, query } from "./http.mjs";
import {
  buildCatalog,
  buildRegistryIndex,
  appDetail,
  getApp,
  getVersion,
  install,
  getCoordinate,
  touchCoordinate,
  requestAccess,
  getAccessStatus,
} from "./registry.mjs";
import { manifestToYaml } from "./manifest.mjs";
import { listBundle, readBundleText, readDownloadBlob } from "./bundleStore.mjs";
import { canAccess } from "./auth/access.mjs";
import { verifyDownloadToken } from "./auth/session.mjs";

const BUNDLE_PORT = 5182;

// 번들 URL prefix.
// - 프로덕션(standalone): 동일 오리진 `/_bundle`(Nginx 한 블록, 별도 포트 불필요).
// - dev/LAN: 별도 오리진 번들 서버(:5182) — 요청 Host 에서 유도(loopback·LAN 모두 동작).
function bundlePrefix(req) {
  if (process.env.NODE_ENV === "production") return "/_bundle";
  const host = String(req.headers.host || "127.0.0.1:5180").split(":")[0];
  return `http://${host}:${BUNDLE_PORT}`;
}

// 게시된 버전 결정: ?version= 우선, 없으면 app.currentVersion.
function resolveVersion(appId, q) {
  const app = getApp(appId);
  if (!app) return null;
  const version = q.get("version") || app.currentVersion;
  if (!version) return null;
  const v = getVersion(appId, version);
  return v || null;
}

export function handleCatalog(req, res) {
  const q = query(req);
  const cards = buildCatalog({
    division: q.get("division") || undefined,
    category: q.get("category") || undefined,
    q: q.get("q") || undefined,
    sort: q.get("sort") || undefined,
  });
  return sendJson(res, 200, { items: cards, total: cards.length });
}

export function handleAppDetail(req, res, params) {
  const detail = appDetail(params.appId);
  if (!detail) return sendJson(res, 404, { error: "not_found" });
  return sendJson(res, 200, detail);
}

export function handleManifest(req, res, params) {
  const q = query(req);
  const v = resolveVersion(params.appId, q);
  if (!v) return sendJson(res, 404, { error: "not_found" });
  if (q.get("format") === "json")
    return sendJson(res, 200, v.manifest);
  return sendText(res, 200, manifestToYaml(v.manifest), "text/yaml; charset=utf-8");
}

export function handleMcp(req, res, params) {
  const q = query(req);
  const v = resolveVersion(params.appId, q);
  if (!v) return sendJson(res, 404, { error: "not_found" });
  return sendJson(res, 200, v.mcp);
}

// 번들 다운로드 — AI Works 가 pull 하는 지점.
//  single-html: 원본 index.html (text/html) → 소비자가 srcdoc 로 실행.
//  build:       파일 세트 JSON { kind, entry, files:[{path,content}], runUrl }.
//  두 경우 모두 X-Bundle-Checksum / X-Bundle-Kind 헤더로 무결성·형태 통지.
export function handleBundle(req, res, params) {
  const q = query(req);
  const v = resolveVersion(params.appId, q);
  if (!v) return sendJson(res, 404, { error: "not_found" });
  const headers = {
    "X-Bundle-Checksum": v.checksum,
    "X-Bundle-Kind": v.kind,
    "X-Bundle-Version": v.version,
  };
  // local: 스토어는 실행하지 않는다. 실행·다운로드 정보(JSON)만 통지.
  //  다운로드는 동일 API 오리진 상대경로(/api/apps/:id/download).
  if (v.kind === "local") {
    const q = `?version=${encodeURIComponent(v.version)}`;
    for (const [k, val] of Object.entries(headers)) res.setHeader(k, val);
    return sendJson(res, 200, {
      kind: "local",
      version: v.version,
      checksum: v.checksum,
      runtime: "local",
      run: v.manifest.run || null,
      requires_key: v.manifest.requires_key || [],
      models: v.manifest.models || [],
      source_url: v.manifest.source_url || null,
      downloadUrl: v.hasDownload ? `/api/apps/${params.appId}/download${q}` : null,
      entry: v.entry,
    });
  }
  if (v.kind === "single-html") {
    const html = readBundleText(params.appId, v.version, "index.html");
    if (html == null) return sendJson(res, 404, { error: "bundle_missing" });
    res.statusCode = 200;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    for (const [k, val] of Object.entries(headers)) res.setHeader(k, val);
    return res.end(html);
  }
  // build: 텍스트 파일 세트(프로토타입 — 텍스트 자산 기준).
  const list = listBundle(params.appId, v.version);
  const files = list
    .map((f) => ({
      path: f.path,
      content: readBundleText(params.appId, v.version, f.path),
    }))
    .filter((f) => f.content != null);
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  for (const [k, val] of Object.entries(headers)) res.setHeader(k, val);
  return res.end(
    JSON.stringify({
      kind: "build",
      entry: v.entry,
      checksum: v.checksum,
      runUrl: `${bundlePrefix(req)}/${params.appId}/${v.version}/${v.entry}`,
      files,
    })
  );
}

export function handleRegistryIndex(req, res) {
  const index = buildRegistryIndex("");
  // ETag: 게시 앱들의 (appId·version·installs) 지문 — 내용이 같으면 304.
  const fp = index.apps
    .map((a) => `${a.appId}@${a.version}#${a.installs}`)
    .sort()
    .join("|");
  const etag = `"reg-${index.apps.length}-${hash32(fp)}"`;
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("ETag", etag);
  if (req.headers["if-none-match"] === etag) {
    res.statusCode = 304;
    return res.end();
  }
  return sendJson(res, 200, index);
}

// 가벼운 32bit 해시(FNV-1a) — ETag 지문용.
function hash32(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return h.toString(16);
}

export async function handleInstall(req, res, params) {
  const n = install(params.appId);
  if (n == null) return sendJson(res, 404, { error: "not_found" });
  return sendJson(res, 200, { installs: n });
}

// 앱 신청 — 로그인 사용자가 이 앱 사용을 요청(pending). 관리자 승인 시 URL 부여.
export async function handleRequestAccess(req, res, params) {
  if (!getApp(params.appId)) return sendJson(res, 404, { error: "not_found" });
  const r = requestAccess(params.appId, req.user.id);
  return sendJson(res, 200, { status: r.status });
}
// 내 앱 접근 상태 — "none"|"pending"|"approved"|"rejected". 관리자는 항상 approved.
export function handleMyAccess(req, res, params) {
  const status = req.user?.role === "admin" ? "approved" : getAccessStatus(params.appId, req.user.id);
  return sendJson(res, 200, { status });
}

// local 앱 다운로드 ZIP(불투명 블롭) 서빙 — 권한 인정된 사용자만 원파일을 받는다.
//  인가 경로 2가지:
//   (1) 좌표 해석으로 발급된 단기 서명 토큰(?token=) — AI Works 하네스 흐름.
//   (2) 토큰 없이 직접: 로그인 사용자 + canAccess(access ∩ division) 게이트.
export function handleDownload(req, res, params) {
  const q = query(req);
  const v = resolveVersion(params.appId, q);
  if (!v) return sendJson(res, 404, { error: "not_found" });
  if (v.kind !== "local") return sendJson(res, 400, { error: "not_local" });

  const token = q.get("token");
  let usedCoordinateId = null;
  if (token) {
    // (1) 토큰 경로 — 좌표 해석 시 발급된 단기 토큰 검증.
    const payload = verifyDownloadToken(token);
    if (!payload) return sendJson(res, 401, { error: "bad_or_expired_token" });
    if (payload.appId !== params.appId || payload.version !== v.version)
      return sendJson(res, 401, { error: "token_mismatch" });
    const coord = getCoordinate(payload.coordinateId);
    if (!coord || coord.status !== "active")
      return sendJson(res, 410, { error: "coordinate_revoked" });
    usedCoordinateId = payload.coordinateId;
  } else {
    // (2) 직접 경로 — 권한 인정된 사용자만. (access ∩ division)
    const verdict = canAccess(req.user, {
      access: v.manifest.access,
      division: v.manifest.division,
    });
    if (!verdict.ok)
      return sendJson(res, verdict.reason === "unauthenticated" ? 401 : 403, {
        error: "forbidden",
        reason: verdict.reason,
      });
  }

  const buf = readDownloadBlob(params.appId, v.version);
  if (!buf) return sendJson(res, 404, { error: "download_missing" });
  if (usedCoordinateId) touchCoordinate(usedCoordinateId); // openship ApiKey lastUsedAt
  return sendBuffer(res, 200, buf, "application/zip", {
    "Content-Disposition": `attachment; filename="${params.appId}-${v.version}.zip"`,
    "X-Bundle-Checksum": v.checksum,
    "X-Bundle-Version": v.version,
  });
}
